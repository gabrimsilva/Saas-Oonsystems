-- Link público da loja (oonsystems.com.br/<slug>) com troca controlada.
-- 1) Gatilho em estabelecimentos valida o link (formato, nomes do sistema e
--    links antigos de outra loja) em qualquer caminho: plataforma, tela
--    Estabelecimentos do cliente ou cadastro.
-- 2) Ao trocar, o link antigo fica guardado e quem entrar nele vê um aviso
--    com o novo (sem redirecionar). O identificador do cliente (tenants.slug)
--    acompanha quando era igual ao da loja.
-- 3) A plataforma troca o link pelo "Editar cliente".
-- Desfazer: supabase/rollbacks/20261206140000_links_lojas_desfazer.sql

CREATE TABLE IF NOT EXISTS public.estabelecimento_links_antigos (
    slug TEXT PRIMARY KEY,
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    trocado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS estabelecimento_links_antigos_estab_idx ON public.estabelecimento_links_antigos (estabelecimento_id);
-- Sem políticas: só as funções abaixo leem e gravam
ALTER TABLE public.estabelecimento_links_antigos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.estabelecimento_links_antigos FROM anon, authenticated;

-- Primeiro trecho do endereço que já é tela do sistema
CREATE OR REPLACE FUNCTION public.fn_slug_reservado(p_slug text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
    SELECT p_slug = ANY (ARRAY[
        'admin', 'api', 'app', 'assets', 'auditoria', 'aguardando-pagamento', 'avaliar', 'cadastro', 'cardapio',
        'catalogo', 'categorias', 'checkout', 'comandas', 'complementos', 'configuracoes', 'dashboard', 'dev',
        'editar-categoria', 'editar-funcionario', 'editar-item-estoque', 'editar-produto', 'entregadores',
        'estabelecimentos', 'estoque', 'estoque-produtos', 'funcionarios', 'historico', 'historico-comandas',
        'historico-movimentacoes', 'historico-vendas', 'login', 'logout', 'meu-plano', 'meus-pedidos', 'metricas',
        'nova-categoria', 'novo-funcionario', 'novo-item-estoque', 'novo-produto', 'oonsystems', 'pdv', 'pedido',
        'pedidos', 'plataforma', 'politicas-privacidade', 'produtos', 'recuperar-senha', 'reset-password',
        'sistema', 'static', 'sugestoes', 'suporte', 'termos-uso', 'usuario-bloqueado', 'usuarios', 'www'
    ]) OR p_slug LIKE 'configuracoes-%' OR p_slug LIKE 'pizzaria-%';
$$;

CREATE OR REPLACE FUNCTION public.fn_estabelecimentos_slug_validar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.slug IS NOT DISTINCT FROM OLD.slug THEN
        RETURN NEW;
    END IF;
    NEW.slug := lower(btrim(coalesce(NEW.slug, '')));
    IF length(NEW.slug) NOT BETWEEN 2 AND 60 OR NEW.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN
        RAISE EXCEPTION 'Link inválido: use de 2 a 60 letras minúsculas, números e hífen (ex.: minha-loja)' USING ERRCODE = '22023';
    END IF;
    IF public.fn_slug_reservado(NEW.slug) THEN
        RAISE EXCEPTION 'O link "%" é usado pelo sistema. Escolha outro.', NEW.slug USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.estabelecimento_links_antigos l
                WHERE l.slug = NEW.slug AND l.estabelecimento_id <> NEW.id) THEN
        RAISE EXCEPTION 'O link "%" já foi de outra loja (estabelecimentos_slug_unico). Escolha outro.', NEW.slug USING ERRCODE = '23505';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_estabelecimentos_slug_validar() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_estabelecimentos_slug_validar ON public.estabelecimentos;
CREATE TRIGGER trg_estabelecimentos_slug_validar
    BEFORE INSERT OR UPDATE OF slug ON public.estabelecimentos
    FOR EACH ROW EXECUTE FUNCTION public.fn_estabelecimentos_slug_validar();

CREATE OR REPLACE FUNCTION public.fn_estabelecimentos_slug_trocado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    -- Voltou para um link antigo dela mesma: deixa de ser "antigo"
    DELETE FROM public.estabelecimento_links_antigos WHERE slug = NEW.slug;
    INSERT INTO public.estabelecimento_links_antigos (slug, estabelecimento_id)
    VALUES (OLD.slug, NEW.id)
    ON CONFLICT (slug) DO UPDATE SET estabelecimento_id = EXCLUDED.estabelecimento_id, trocado_em = now();
    -- Identificador do cliente acompanha a loja quando eram iguais
    UPDATE public.tenants t SET slug = NEW.slug
     WHERE t.id = NEW.tenant_id AND t.slug = OLD.slug
       AND NOT EXISTS (SELECT 1 FROM public.tenants o WHERE o.slug = NEW.slug AND o.id <> t.id);
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_estabelecimentos_slug_trocado() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_estabelecimentos_slug_trocado ON public.estabelecimentos;
CREATE TRIGGER trg_estabelecimentos_slug_trocado
    AFTER UPDATE OF slug ON public.estabelecimentos
    FOR EACH ROW WHEN (OLD.slug IS DISTINCT FROM NEW.slug)
    EXECUTE FUNCTION public.fn_estabelecimentos_slug_trocado();

-- Página pública: link antigo → link novo e nome da loja (só de loja ativa)
CREATE OR REPLACE FUNCTION public.catalogo_link_novo(p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT jsonb_build_object('slug', e.slug, 'nome', coalesce(nullif(btrim(t.nome_fantasia), ''), e.nome))
      FROM public.estabelecimento_links_antigos l
      JOIN public.estabelecimentos e ON e.id = l.estabelecimento_id
      JOIN public.tenants t ON t.id = e.tenant_id
     WHERE l.slug = lower(btrim(p_slug))
       AND public.fn_estabelecimento_ativo(e.id);
$$;
REVOKE ALL ON FUNCTION public.catalogo_link_novo(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalogo_link_novo(text) TO anon, authenticated;

-- Plataforma: lojas do cliente e troca do link
CREATE OR REPLACE FUNCTION public.plataforma_lojas_cliente(p_tenant_id uuid)
RETURNS TABLE (id uuid, nome text, slug text, ativo boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    IF NOT public.fn_is_plataforma_admin() THEN
        RAISE EXCEPTION 'Acesso restrito à administração da plataforma' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
        SELECT e.id, e.nome::text, e.slug::text, e.ativo
          FROM public.estabelecimentos e
         WHERE e.tenant_id = p_tenant_id
         ORDER BY e.criado_em;
END;
$$;
REVOKE ALL ON FUNCTION public.plataforma_lojas_cliente(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plataforma_lojas_cliente(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.plataforma_alterar_link(p_estabelecimento_id uuid, p_slug text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_slug text;
BEGIN
    IF NOT public.fn_is_plataforma_admin() THEN
        RAISE EXCEPTION 'Acesso restrito à administração da plataforma' USING ERRCODE = '42501';
    END IF;
    BEGIN
        UPDATE public.estabelecimentos SET slug = p_slug WHERE id = p_estabelecimento_id
        RETURNING slug INTO v_slug;
    EXCEPTION WHEN unique_violation THEN
        IF SQLERRM LIKE 'O link%' THEN RAISE; END IF;
        RAISE EXCEPTION 'O link "%" já é de outra loja. Escolha outro.', lower(btrim(p_slug)) USING ERRCODE = '23505';
    END;
    IF v_slug IS NULL THEN
        RAISE EXCEPTION 'Loja não encontrada';
    END IF;
    RETURN v_slug;
END;
$$;
REVOKE ALL ON FUNCTION public.plataforma_alterar_link(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plataforma_alterar_link(uuid, text) TO authenticated;
