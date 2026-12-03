-- Desfaz 20261205120000_food_complementos.sql (voltar o site e a função
-- catalogo-pedidos antes). ATENÇÃO: apaga os grupos e opções cadastrados.
-- Vendas e comandas já gravadas mantêm o bloco "complementos" (só leitura).
BEGIN;
-- Conferência volta à versão da Fase 4 (pizza e combo)
CREATE OR REPLACE FUNCTION public.fn_conferir_pizzas_itens(p_estabelecimento_id uuid, p_novos jsonb, p_antigos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
    v_saida JSONB := '[]'::jsonb;
    e JSONB;
    v_bloco TEXT;
    v_entrada JSONB;
    v_calc JSONB;
    v_qtd INTEGER;
    v_nome TEXT;
BEGIN
    IF jsonb_typeof(p_novos) IS DISTINCT FROM 'array' THEN
        RETURN p_novos;
    END IF;
    FOR e IN SELECT x FROM jsonb_array_elements(p_novos) x LOOP
        v_bloco := CASE WHEN jsonb_typeof(e -> 'pizza') = 'object' THEN 'pizza'
                        WHEN jsonb_typeof(e -> 'combo') = 'object' THEN 'combo' END;
        IF v_bloco IS NOT NULL
           AND NOT (jsonb_typeof(p_antigos) = 'array'
                    AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_antigos) o WHERE o -> v_bloco = e -> v_bloco)) THEN
            v_nome := coalesce(e #>> '{produto,nome}', CASE WHEN v_bloco = 'pizza' THEN 'Pizza' ELSE 'Combo' END);
            v_entrada := e -> v_bloco -> 'entrada';
            IF jsonb_typeof(v_entrada) IS DISTINCT FROM 'object' THEN
                RAISE EXCEPTION '%: item sem a montagem. Remova e monte de novo.', v_nome;
            END IF;
            v_qtd := coalesce(nullif(e ->> 'quantidade', '')::numeric::int, 1);
            v_calc := CASE WHEN v_bloco = 'pizza'
                           THEN public.pizza_precificar(p_estabelecimento_id, v_entrada || jsonb_build_object('quantidade', v_qtd))
                           ELSE public.combo_precificar(p_estabelecimento_id, v_entrada || jsonb_build_object('quantidade', v_qtd)) END;
            IF (v_calc ->> 'preco_unitario')::numeric IS DISTINCT FROM nullif(e -> v_bloco ->> 'preco_unitario', '')::numeric THEN
                RAISE EXCEPTION '%: o preço mudou no cardápio. Remova e monte de novo.', v_nome;
            END IF;
            e := jsonb_set(e, ARRAY[v_bloco], v_calc || jsonb_build_object(
                     'uid', coalesce(e -> v_bloco ->> 'uid', gen_random_uuid()::text),
                     'entrada', v_entrada));
            IF jsonb_typeof(e -> 'produto') = 'object' THEN
                e := jsonb_set(e, '{produto,custo}', coalesce(v_calc -> 'custo_unitario', 'null'::jsonb));
            END IF;
        END IF;
        v_saida := v_saida || jsonb_build_array(e);
    END LOOP;
    RETURN v_saida;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_conferir_pizzas_itens(uuid, jsonb, jsonb) FROM PUBLIC, anon;
-- Os gatilhos fn_sales/fn_comandas_conferir_pizzas continuam válidos (só
-- procuram também "complementos"; sem o bloco, nada muda).
DROP FUNCTION IF EXISTS public.complementos_precificar(uuid, jsonb);
DROP FUNCTION IF EXISTS public.catalogo_complementos(uuid);
DROP TABLE IF EXISTS public.produto_complemento_grupos;
DROP TABLE IF EXISTS public.complemento_opcoes;
DROP TABLE IF EXISTS public.complemento_grupos;
DELETE FROM public.tenant_modulos WHERE modulo = 'complementos';
ALTER TABLE public.modulos DISABLE TRIGGER USER;
DELETE FROM public.modulos WHERE codigo = 'complementos';
ALTER TABLE public.modulos ENABLE TRIGGER USER;
-- fn_tenant_modulos_iniciais: a lista com 'complementos' continua válida sem o módulo.
COMMIT;
