-- Desfaz 20261203140000_pizzaria_catalogo.sql.
-- ATENÇÃO: voltar o site para a versão anterior ANTES (o catálogo novo pede a coluna tipo).
BEGIN;
DROP FUNCTION IF EXISTS public.catalogo_pizzaria(uuid);
REVOKE SELECT (tipo) ON public.produtos FROM anon;
COMMIT;
