-- Desfaz 20261204160000_food_entregadores.sql.
-- ATENÇÃO: apaga o cadastro de entregadores e o histórico de entregas.
-- Voltar o site antes. Rodar só com confirmação.
BEGIN;
DROP TRIGGER IF EXISTS trg_pedidos_entregas ON public.pedidos;
DROP FUNCTION IF EXISTS public.fn_pedidos_entregas();
DROP FUNCTION IF EXISTS public.entregador_definir_disponivel(uuid, boolean);
DROP FUNCTION IF EXISTS public.entrega_atribuir(uuid, uuid);
DROP FUNCTION IF EXISTS public.fn_entrega_evento(uuid, uuid, text, text, text);
DROP TABLE IF EXISTS public.entregas_eventos;
DROP TABLE IF EXISTS public.entregas;
DROP TABLE IF EXISTS public.entregadores;
DELETE FROM public.tenant_modulos WHERE modulo = 'entregadores';
ALTER TABLE public.modulos DISABLE TRIGGER USER;
DELETE FROM public.modulos WHERE codigo = 'entregadores';
ALTER TABLE public.modulos ENABLE TRIGGER USER;
COMMIT;
