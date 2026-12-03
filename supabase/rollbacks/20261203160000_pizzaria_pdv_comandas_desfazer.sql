-- Desfaz 20261203160000_pizzaria_pdv_comandas.sql (só a conferência no banco;
-- vendas e comandas já gravadas não mudam).
BEGIN;
DROP TRIGGER IF EXISTS trg_sales_conferir_pizzas ON public.sales;
DROP TRIGGER IF EXISTS trg_comandas_conferir_pizzas ON public.comandas;
DROP FUNCTION IF EXISTS public.fn_sales_conferir_pizzas();
DROP FUNCTION IF EXISTS public.fn_comandas_conferir_pizzas();
DROP FUNCTION IF EXISTS public.fn_conferir_pizzas_itens(uuid, jsonb, jsonb);
COMMIT;
