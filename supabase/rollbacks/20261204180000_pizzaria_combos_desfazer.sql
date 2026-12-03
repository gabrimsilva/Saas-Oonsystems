-- Desfaz 20261204180000_pizzaria_combos.sql (voltar o site e a função
-- catalogo-pedidos antes). Combos cadastrados do tipo "escolha" são apagados.
BEGIN;
DROP FUNCTION IF EXISTS public.catalogo_combos(uuid);
DROP FUNCTION IF EXISTS public.combo_precificar(uuid, jsonb);
DROP FUNCTION IF EXISTS public.fn_combo_disponivel(uuid);
DROP TABLE IF EXISTS public.pizza_combo_item_opcoes;
DELETE FROM public.pizza_combo_itens WHERE tipo = 'escolha';
ALTER TABLE public.pizza_combo_itens DROP CONSTRAINT IF EXISTS pizza_combo_itens_formato;
ALTER TABLE public.pizza_combo_itens DROP CONSTRAINT IF EXISTS pizza_combo_itens_tipo_check;
ALTER TABLE public.pizza_combo_itens ADD CONSTRAINT pizza_combo_itens_tipo_check CHECK (tipo IN ('pizza', 'produto'));
ALTER TABLE public.pizza_combo_itens ADD CONSTRAINT pizza_combo_itens_check CHECK ((tipo = 'pizza') = (tamanho_id IS NOT NULL));
ALTER TABLE public.pizza_combo_itens ALTER COLUMN produto_id SET NOT NULL;
-- fn_conferir_pizzas_itens / gatilhos: a versão com combos continua válida
-- sem combos; para voltar exatamente, recriar a de 20261203160000.
COMMIT;
