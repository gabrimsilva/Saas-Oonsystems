-- Acompanhamento em tempo real para o cliente do catálogo (Food e lojas comuns).
-- Quando a loja muda o status (ou o pedido é cancelado / o pagamento muda),
-- manda um aviso VAZIO no canal público "pedido-cliente:<id do pedido>". O
-- aviso não leva dado nenhum: a página do cliente só busca de novo pela
-- função catalogo-pedidos, que já confere tudo. O id do pedido (UUID) é o
-- mesmo que o cliente já usa na página de acompanhamento.
-- Falha no aviso nunca impede a mudança do pedido.
-- Desfazer: supabase/rollbacks/20261206120000_aviso_pedido_cliente_desfazer.sql

CREATE OR REPLACE FUNCTION public.fn_avisar_cliente_pedido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    BEGIN
        PERFORM realtime.send('{}'::jsonb, 'mudou', 'pedido-cliente:' || NEW.id::text, false);
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Aviso ao cliente do pedido % falhou: %', NEW.id, SQLERRM;
    END;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_avisar_cliente_pedido() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_avisar_cliente_pedido ON public.pedidos;
CREATE TRIGGER trg_avisar_cliente_pedido
    AFTER UPDATE OF status, cancelado, mercado_pago_status ON public.pedidos
    FOR EACH ROW
    WHEN (NEW.origem = 'catalogo' AND (
        OLD.status IS DISTINCT FROM NEW.status
        OR OLD.cancelado IS DISTINCT FROM NEW.cancelado
        OR OLD.mercado_pago_status IS DISTINCT FROM NEW.mercado_pago_status))
    EXECUTE FUNCTION public.fn_avisar_cliente_pedido();
