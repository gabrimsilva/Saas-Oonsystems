-- Desfaz 20261206140000_links_lojas.sql (os links atuais das lojas continuam como estão)
BEGIN;
DROP FUNCTION IF EXISTS public.plataforma_alterar_link(uuid, text);
DROP FUNCTION IF EXISTS public.plataforma_lojas_cliente(uuid);
DROP FUNCTION IF EXISTS public.catalogo_link_novo(text);
DROP TRIGGER IF EXISTS trg_estabelecimentos_slug_trocado ON public.estabelecimentos;
DROP TRIGGER IF EXISTS trg_estabelecimentos_slug_validar ON public.estabelecimentos;
DROP FUNCTION IF EXISTS public.fn_estabelecimentos_slug_trocado();
DROP FUNCTION IF EXISTS public.fn_estabelecimentos_slug_validar();
DROP FUNCTION IF EXISTS public.fn_slug_reservado(text);
DROP TABLE IF EXISTS public.estabelecimento_links_antigos;
COMMIT;
