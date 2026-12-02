-- Desfaz 20261202220000_pizzaria_base.sql (apaga só o que ela criou).
-- ATENÇÃO: apaga os cadastros de pizzaria das lojas. Rodar só com confirmação.
BEGIN;

DROP FUNCTION IF EXISTS public.pizza_precificar(uuid, jsonb);

DROP TABLE IF EXISTS public.pizza_combo_itens;
DROP TABLE IF EXISTS public.pizza_combos;
DROP TABLE IF EXISTS public.pizza_produto_categorias;
DROP TABLE IF EXISTS public.pizza_complemento_precos;
DROP TABLE IF EXISTS public.pizza_complementos;
DROP TABLE IF EXISTS public.pizza_sabor_ingredientes;
DROP TABLE IF EXISTS public.pizza_ingredientes;
DROP TABLE IF EXISTS public.pizza_sabor_precos;
DROP TABLE IF EXISTS public.pizza_sabores;
DROP TABLE IF EXISTS public.pizza_tamanhos;
DROP TABLE IF EXISTS public.pizza_config;

DROP INDEX IF EXISTS public.produtos_id_estab_uk;
DROP INDEX IF EXISTS public.categorias_id_estab_uk;
ALTER TABLE public.produtos DROP CONSTRAINT IF EXISTS produtos_tipo_check;
ALTER TABLE public.produtos DROP COLUMN IF EXISTS tipo;

DELETE FROM public.tenant_modulos WHERE modulo = 'pizzaria';
-- modulos protege serviço de sistema contra exclusão: desliga a proteção só aqui
ALTER TABLE public.modulos DISABLE TRIGGER USER;
DELETE FROM public.modulos WHERE codigo = 'pizzaria';
ALTER TABLE public.modulos ENABLE TRIGGER USER;

CREATE OR REPLACE FUNCTION public.fn_tenant_modulos_iniciais()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    INSERT INTO public.tenant_modulos (tenant_id, modulo)
    SELECT NEW.id, m.codigo
    FROM public.modulos m
    WHERE m.sistema OR m.codigo IN ('produto', 'usuarios');
    RETURN NEW;
END;
$$;

COMMIT;
