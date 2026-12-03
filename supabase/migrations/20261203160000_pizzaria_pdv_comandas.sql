-- Módulo Pizzaria, etapa 4: pizza no PDV e nas comandas.
-- Ao gravar uma venda (sales.items) ou comanda (comandas.itens), cada pizza
-- nova ou alterada é recalculada por pizza_precificar: se o preço não bater,
-- a gravação é recusada; se bater, a cópia oficial (detalhes, custo) substitui
-- a enviada pela tela. Pizzas já gravadas e iguais não são conferidas de novo
-- (mudar o cardápio não trava uma comanda aberta).
-- Desfazer: supabase/rollbacks/20261203160000_pizzaria_pdv_comandas_desfazer.sql

CREATE OR REPLACE FUNCTION public.fn_conferir_pizzas_itens(p_estabelecimento_id uuid, p_novos jsonb, p_antigos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
    v_saida JSONB := '[]'::jsonb;
    e JSONB;
    v_entrada JSONB;
    v_calc JSONB;
    v_qtd INTEGER;
    v_nome TEXT;
BEGIN
    IF jsonb_typeof(p_novos) IS DISTINCT FROM 'array' THEN
        RETURN p_novos;
    END IF;

    FOR e IN SELECT x FROM jsonb_array_elements(p_novos) x LOOP
        IF jsonb_typeof(e -> 'pizza') = 'object'
           AND NOT (jsonb_typeof(p_antigos) = 'array'
                    AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_antigos) o WHERE o -> 'pizza' = e -> 'pizza')) THEN
            v_nome := coalesce(e #>> '{produto,nome}', 'Pizza');
            v_entrada := e -> 'pizza' -> 'entrada';
            IF jsonb_typeof(v_entrada) IS DISTINCT FROM 'object' THEN
                RAISE EXCEPTION '%: pizza sem a montagem. Remova e monte de novo.', v_nome;
            END IF;
            v_qtd := coalesce(nullif(e ->> 'quantidade', '')::numeric::int, 1);
            v_calc := public.pizza_precificar(p_estabelecimento_id, v_entrada || jsonb_build_object('quantidade', v_qtd));
            IF (v_calc ->> 'preco_unitario')::numeric IS DISTINCT FROM nullif(e -> 'pizza' ->> 'preco_unitario', '')::numeric THEN
                RAISE EXCEPTION '%: o preço da pizza mudou no cardápio. Remova e monte de novo.', v_nome;
            END IF;
            e := jsonb_set(e, '{pizza}', v_calc || jsonb_build_object(
                     'uid', coalesce(e -> 'pizza' ->> 'uid', gen_random_uuid()::text),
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

CREATE OR REPLACE FUNCTION public.fn_sales_conferir_pizzas()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.items IS NOT DISTINCT FROM OLD.items THEN
        RETURN NEW;
    END IF;
    IF NEW.items IS NULL OR position('"pizza"' IN NEW.items::text) = 0 THEN
        RETURN NEW;
    END IF;
    NEW.items := public.fn_conferir_pizzas_itens(NEW.estabelecimento_id, NEW.items,
                                                CASE WHEN TG_OP = 'UPDATE' THEN OLD.items END);
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_comandas_conferir_pizzas()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.itens IS NOT DISTINCT FROM OLD.itens THEN
        RETURN NEW;
    END IF;
    IF NEW.itens IS NULL OR position('"pizza"' IN NEW.itens::text) = 0 THEN
        RETURN NEW;
    END IF;
    NEW.itens := public.fn_conferir_pizzas_itens(NEW.estabelecimento_id, NEW.itens,
                                                CASE WHEN TG_OP = 'UPDATE' THEN OLD.itens END);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_conferir_pizzas ON public.sales;
CREATE TRIGGER trg_sales_conferir_pizzas
    BEFORE INSERT OR UPDATE OF items ON public.sales
    FOR EACH ROW EXECUTE FUNCTION public.fn_sales_conferir_pizzas();

DROP TRIGGER IF EXISTS trg_comandas_conferir_pizzas ON public.comandas;
CREATE TRIGGER trg_comandas_conferir_pizzas
    BEFORE INSERT OR UPDATE OF itens ON public.comandas
    FOR EACH ROW EXECUTE FUNCTION public.fn_comandas_conferir_pizzas();
