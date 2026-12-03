-- Módulo Pizzaria, etapa 3: catálogo.
-- * O visitante passa a ler produtos.tipo (o catálogo separa as linhas de pizza).
--   APLICAR ANTES de publicar o site desta etapa: sem isso o catálogo quebra.
-- * catalogo_pizzaria: cardápio de pizza da loja para o visitante, sem custos,
--   só o que está ativo e só com o módulo ligado e a loja liberada.
-- * pizza_precificar passa a devolver 'detalhes' (linhas prontas para cozinha,
--   cupom, kanban e WhatsApp). Mesmo cálculo de preço da etapa 1.
-- Desfazer: supabase/rollbacks/20261203140000_pizzaria_catalogo_desfazer.sql

GRANT SELECT (tipo) ON public.produtos TO anon;

CREATE OR REPLACE FUNCTION public.catalogo_pizzaria(p_estabelecimento_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_tamanhos JSONB;
BEGIN
    IF NOT public.fn_estabelecimento_ativo(p_estabelecimento_id)
       OR NOT public.fn_modulo_ativo(p_estabelecimento_id, 'pizzaria') THEN
        RETURN NULL;
    END IF;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', t.id, 'nome', t.nome, 'diametro_cm', t.diametro_cm, 'fatias', t.fatias,
               'max_sabores', t.max_sabores) ORDER BY t.ordem, t.nome), '[]'::jsonb)
      INTO v_tamanhos
      FROM public.pizza_tamanhos t
     WHERE t.estabelecimento_id = p_estabelecimento_id AND t.ativo;

    RETURN jsonb_build_object(
        'regra_preco', coalesce((SELECT regra_preco FROM public.pizza_config WHERE estabelecimento_id = p_estabelecimento_id), 'maior'),
        'tamanhos', v_tamanhos,
        'categorias', (
            SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome) ORDER BY c.ordem, c.nome), '[]'::jsonb)
              FROM public.pizza_categorias c
             WHERE c.estabelecimento_id = p_estabelecimento_id AND c.ativo),
        'sabores', (
            SELECT coalesce(jsonb_agg(jsonb_build_object(
                       'id', s.id, 'nome', s.nome, 'descricao', s.descricao, 'imagem', s.imagem_path,
                       'categoria_id', CASE WHEN c.ativo THEN s.categoria_id END,
                       'precos', (SELECT coalesce(jsonb_agg(jsonb_build_object('tamanho_id', sp.tamanho_id, 'preco', sp.preco)), '[]'::jsonb)
                                    FROM public.pizza_sabor_precos sp
                                    JOIN public.pizza_tamanhos t ON t.id = sp.tamanho_id AND t.ativo
                                   WHERE sp.sabor_id = s.id AND sp.disponivel),
                       'ingredientes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'nome', i.nome, 'removivel', si.removivel) ORDER BY si.ordem), '[]'::jsonb)
                                          FROM public.pizza_sabor_ingredientes si
                                          JOIN public.pizza_ingredientes i ON i.id = si.ingrediente_id
                                         WHERE si.sabor_id = s.id))
                     ORDER BY s.ordem, s.nome), '[]'::jsonb)
              FROM public.pizza_sabores s
              LEFT JOIN public.pizza_categorias c ON c.id = s.categoria_id
             WHERE s.estabelecimento_id = p_estabelecimento_id AND s.ativo),
        'complementos', (
            SELECT coalesce(jsonb_agg(jsonb_build_object(
                       'id', x.id, 'tipo', x.tipo, 'nome', x.nome, 'descricao', x.descricao, 'max_quantidade', x.max_quantidade,
                       'precos', (SELECT coalesce(jsonb_agg(jsonb_build_object('tamanho_id', cp.tamanho_id, 'preco', cp.preco)), '[]'::jsonb)
                                    FROM public.pizza_complemento_precos cp
                                    JOIN public.pizza_tamanhos t ON t.id = cp.tamanho_id AND t.ativo
                                   WHERE cp.complemento_id = x.id AND cp.disponivel))
                     ORDER BY x.tipo, x.ordem, x.nome), '[]'::jsonb)
              FROM public.pizza_complementos x
             WHERE x.estabelecimento_id = p_estabelecimento_id AND x.ativo),
        'linhas', (
            SELECT coalesce(jsonb_agg(jsonb_build_object(
                       'produto_id', p.id,
                       'categorias', (SELECT coalesce(jsonb_agg(pc.categoria_id), '[]'::jsonb)
                                        FROM public.pizza_produto_categorias pc WHERE pc.produto_id = p.id))), '[]'::jsonb)
              FROM public.produtos p
             WHERE p.estabelecimento_id = p_estabelecimento_id AND p.tipo = 'pizza' AND p.ativo)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.catalogo_pizzaria(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalogo_pizzaria(uuid) TO anon, authenticated, service_role;

-- ------------------------------------------------------------ preço + detalhes
CREATE OR REPLACE FUNCTION public.pizza_precificar(p_estabelecimento_id uuid, p_item jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_produto RECORD;
    v_tamanho RECORD;
    v_regra VARCHAR(10);
    v_sabor_ids UUID[];
    v_n INTEGER;
    v_sabores JSONB := '[]'::jsonb;
    v_soma NUMERIC := 0;
    v_maior NUMERIC := 0;
    v_custo_sabores NUMERIC := 0;
    v_custo_ok BOOLEAN := true;
    v_base NUMERIC;
    v_borda JSONB := NULL;
    v_preco_borda NUMERIC := 0;
    v_custo_borda NUMERIC := 0;
    v_adicionais JSONB := '[]'::jsonb;
    v_preco_adic NUMERIC := 0;
    v_custo_adic NUMERIC := 0;
    v_removidos JSONB := '[]'::jsonb;
    v_qtd INTEGER;
    v_obs TEXT;
    v_unit NUMERIC;
    v_custo NUMERIC;
    r RECORD;
    v_id UUID;
    v_q INTEGER;
    v_restringe BOOLEAN;
    v_det JSONB;
BEGIN
    -- Quem chama: o servidor do catálogo (service_role) ou um usuário da própria loja
    IF coalesce(auth.role(), '') <> 'service_role'
       AND NOT (p_estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())) THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF NOT public.fn_modulo_ativo(p_estabelecimento_id, 'pizzaria') THEN
        RAISE EXCEPTION 'O módulo Pizzaria não está ativo para esta loja';
    END IF;
    IF jsonb_typeof(p_item) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Pizza inválida';
    END IF;

    -- Produto (linha de pizza)
    SELECT id, nome INTO v_produto FROM public.produtos
     WHERE id = (p_item ->> 'produto_id')::uuid AND estabelecimento_id = p_estabelecimento_id
       AND tipo = 'pizza' AND ativo;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pizza não encontrada ou indisponível'; END IF;

    -- Tamanho
    SELECT id, nome, max_sabores INTO v_tamanho FROM public.pizza_tamanhos
     WHERE id = (p_item ->> 'tamanho_id')::uuid AND estabelecimento_id = p_estabelecimento_id AND ativo;
    IF NOT FOUND THEN RAISE EXCEPTION 'Escolha um tamanho disponível'; END IF;

    v_regra := coalesce((SELECT regra_preco FROM public.pizza_config WHERE estabelecimento_id = p_estabelecimento_id), 'maior');

    -- Sabores
    IF jsonb_typeof(p_item -> 'sabores') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Escolha ao menos um sabor';
    END IF;
    SELECT array_agg(x::uuid) INTO v_sabor_ids FROM jsonb_array_elements_text(p_item -> 'sabores') x;
    v_n := coalesce(array_length(v_sabor_ids, 1), 0);
    IF v_n = 0 THEN RAISE EXCEPTION 'Escolha ao menos um sabor'; END IF;
    IF v_n > v_tamanho.max_sabores THEN
        RAISE EXCEPTION 'O tamanho % aceita no máximo % sabor(es)', v_tamanho.nome, v_tamanho.max_sabores;
    END IF;
    IF (SELECT count(DISTINCT x) FROM unnest(v_sabor_ids) x) <> v_n THEN
        RAISE EXCEPTION 'Sabor repetido na mesma pizza';
    END IF;

    v_restringe := EXISTS (SELECT 1 FROM public.pizza_produto_categorias WHERE produto_id = v_produto.id);

    FOR r IN
        SELECT s.id, s.nome, s.categoria_id, sp.preco, sp.custo, sp.disponivel, u.ord
          FROM unnest(v_sabor_ids) WITH ORDINALITY u(id, ord)
          LEFT JOIN public.pizza_sabores s
                 ON s.id = u.id AND s.estabelecimento_id = p_estabelecimento_id AND s.ativo
          LEFT JOIN public.pizza_sabor_precos sp
                 ON sp.sabor_id = s.id AND sp.tamanho_id = v_tamanho.id
         ORDER BY u.ord
    LOOP
        IF r.id IS NULL THEN RAISE EXCEPTION 'Sabor não encontrado ou indisponível'; END IF;
        IF r.preco IS NULL OR NOT r.disponivel THEN
            RAISE EXCEPTION 'O sabor % não está disponível no tamanho %', r.nome, v_tamanho.nome;
        END IF;
        IF v_restringe AND NOT EXISTS (
            SELECT 1 FROM public.pizza_produto_categorias
             WHERE produto_id = v_produto.id AND categoria_id = r.categoria_id) THEN
            RAISE EXCEPTION 'O sabor % não faz parte de %', r.nome, v_produto.nome;
        END IF;
        v_soma := v_soma + r.preco;
        v_maior := greatest(v_maior, r.preco);
        IF r.custo IS NULL THEN v_custo_ok := false; ELSE v_custo_sabores := v_custo_sabores + r.custo; END IF;
        v_sabores := v_sabores || jsonb_build_object(
            'id', r.id, 'nome', r.nome, 'fracao', '1/' || v_n, 'preco', r.preco);
    END LOOP;

    v_base := CASE WHEN v_regra = 'media' THEN round(v_soma / v_n, 2) ELSE v_maior END;

    -- Borda
    IF nullif(p_item ->> 'borda_id', '') IS NOT NULL THEN
        SELECT c.id, c.nome, cp.preco, cp.custo, cp.disponivel INTO r
          FROM public.pizza_complementos c
          LEFT JOIN public.pizza_complemento_precos cp ON cp.complemento_id = c.id AND cp.tamanho_id = v_tamanho.id
         WHERE c.id = (p_item ->> 'borda_id')::uuid AND c.estabelecimento_id = p_estabelecimento_id
           AND c.tipo = 'borda' AND c.ativo;
        IF NOT FOUND THEN RAISE EXCEPTION 'Borda não encontrada ou indisponível'; END IF;
        IF r.preco IS NULL OR NOT r.disponivel THEN
            RAISE EXCEPTION 'A borda % não está disponível no tamanho %', r.nome, v_tamanho.nome;
        END IF;
        v_preco_borda := r.preco;
        IF r.custo IS NULL THEN v_custo_ok := false; ELSE v_custo_borda := r.custo; END IF;
        v_borda := jsonb_build_object('id', r.id, 'nome', r.nome, 'preco', r.preco);
    END IF;

    -- Adicionais
    IF p_item ? 'adicionais' AND jsonb_typeof(p_item -> 'adicionais') <> 'array' THEN
        RAISE EXCEPTION 'Adicionais inválidos';
    END IF;
    IF (SELECT count(*) <> count(DISTINCT a ->> 'id') FROM jsonb_array_elements(coalesce(p_item -> 'adicionais', '[]')) a) THEN
        RAISE EXCEPTION 'Adicional repetido: informe a quantidade';
    END IF;
    FOR v_id, v_q IN
        SELECT (a ->> 'id')::uuid, coalesce((a ->> 'quantidade')::int, 1)
          FROM jsonb_array_elements(coalesce(p_item -> 'adicionais', '[]')) a
    LOOP
        SELECT c.id, c.nome, c.max_quantidade, cp.preco, cp.custo, cp.disponivel INTO r
          FROM public.pizza_complementos c
          LEFT JOIN public.pizza_complemento_precos cp ON cp.complemento_id = c.id AND cp.tamanho_id = v_tamanho.id
         WHERE c.id = v_id AND c.estabelecimento_id = p_estabelecimento_id AND c.tipo = 'adicional' AND c.ativo;
        IF NOT FOUND THEN RAISE EXCEPTION 'Adicional não encontrado ou indisponível'; END IF;
        IF r.preco IS NULL OR NOT r.disponivel THEN
            RAISE EXCEPTION 'O adicional % não está disponível no tamanho %', r.nome, v_tamanho.nome;
        END IF;
        IF v_q < 1 OR v_q > r.max_quantidade THEN
            RAISE EXCEPTION 'O adicional % aceita de 1 a %', r.nome, r.max_quantidade;
        END IF;
        v_preco_adic := v_preco_adic + r.preco * v_q;
        IF r.custo IS NULL THEN v_custo_ok := false; ELSE v_custo_adic := v_custo_adic + r.custo * v_q; END IF;
        v_adicionais := v_adicionais || jsonb_build_object('id', r.id, 'nome', r.nome, 'quantidade', v_q, 'preco', r.preco);
    END LOOP;

    -- Ingredientes removidos: só os marcados como removíveis nos sabores escolhidos
    IF p_item ? 'removidos' AND jsonb_typeof(p_item -> 'removidos') <> 'array' THEN
        RAISE EXCEPTION 'Ingredientes removidos inválidos';
    END IF;
    FOR v_id IN SELECT DISTINCT x::uuid FROM jsonb_array_elements_text(coalesce(p_item -> 'removidos', '[]')) x LOOP
        SELECT i.id, i.nome INTO r
          FROM public.pizza_ingredientes i
         WHERE i.id = v_id AND i.estabelecimento_id = p_estabelecimento_id
           AND EXISTS (SELECT 1 FROM public.pizza_sabor_ingredientes si
                        WHERE si.ingrediente_id = i.id AND si.removivel AND si.sabor_id = ANY (v_sabor_ids));
        IF NOT FOUND THEN RAISE EXCEPTION 'Este ingrediente não pode ser removido'; END IF;
        v_removidos := v_removidos || jsonb_build_object('id', r.id, 'nome', r.nome);
    END LOOP;

    v_qtd := coalesce((p_item ->> 'quantidade')::int, 1);
    IF v_qtd < 1 OR v_qtd > 99 THEN RAISE EXCEPTION 'Quantidade inválida'; END IF;
    v_obs := nullif(btrim(coalesce(p_item ->> 'observacoes', '')), '');
    IF length(v_obs) > 500 THEN RAISE EXCEPTION 'Observação com mais de 500 caracteres'; END IF;

    v_unit := v_base + v_preco_borda + v_preco_adic;
    v_custo := CASE WHEN v_custo_ok THEN round(v_custo_sabores / v_n + v_custo_borda + v_custo_adic, 2) END;

    -- Linhas prontas para cozinha, cupom, kanban e WhatsApp (iguais em todo lugar)
    v_det := jsonb_build_array(
        'Tamanho: ' || v_tamanho.nome,
        CASE WHEN v_n > 1 THEN 'Sabores: ' ELSE 'Sabor: ' END ||
            (SELECT string_agg(CASE WHEN v_n > 1 THEN (e ->> 'fracao') || ' ' ELSE '' END || (e ->> 'nome'), ', ' ORDER BY o)
               FROM jsonb_array_elements(v_sabores) WITH ORDINALITY x(e, o)));
    IF v_borda IS NOT NULL THEN
        v_det := v_det || to_jsonb('Borda: ' || (v_borda ->> 'nome'));
    END IF;
    IF jsonb_array_length(v_adicionais) > 0 THEN
        v_det := v_det || to_jsonb('Adicionais: ' ||
            (SELECT string_agg((e ->> 'quantidade') || 'x ' || (e ->> 'nome'), ', ' ORDER BY o)
               FROM jsonb_array_elements(v_adicionais) WITH ORDINALITY x(e, o)));
    END IF;
    IF jsonb_array_length(v_removidos) > 0 THEN
        v_det := v_det || to_jsonb('Sem: ' ||
            (SELECT string_agg(e ->> 'nome', ', ' ORDER BY o) FROM jsonb_array_elements(v_removidos) WITH ORDINALITY x(e, o)));
    END IF;
    IF v_obs IS NOT NULL THEN
        v_det := v_det || to_jsonb('Obs.: ' || v_obs);
    END IF;

    RETURN jsonb_build_object(
        'versao', 1,
        'detalhes', v_det,
        'produto', jsonb_build_object('id', v_produto.id, 'nome', v_produto.nome),
        'tamanho', jsonb_build_object('id', v_tamanho.id, 'nome', v_tamanho.nome),
        'regra_preco', v_regra,
        'sabores', v_sabores,
        'borda', v_borda,
        'adicionais', v_adicionais,
        'removidos', v_removidos,
        'observacoes', v_obs,
        'quantidade', v_qtd,
        'preco_base', v_base,
        'preco_unitario', v_unit,
        'custo_unitario', v_custo,
        'total', v_unit * v_qtd
    );
END;
$$;

