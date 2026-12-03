-- Desfaz 20261206120000_aviso_pedido_cliente.sql (as páginas voltam a só consultar de tempos em tempos)
BEGIN;
DROP TRIGGER IF EXISTS trg_avisar_cliente_pedido ON public.pedidos;
DROP FUNCTION IF EXISTS public.fn_avisar_cliente_pedido();
COMMIT;
