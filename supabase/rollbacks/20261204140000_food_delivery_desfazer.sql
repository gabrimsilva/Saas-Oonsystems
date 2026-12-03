-- Desfaz 20261204140000_food_delivery.sql.
-- ATENÇÃO: voltar o site e a função catalogo-pedidos ANTES.
-- A coluna cliente_referencia fica (não destrutivo); a cópia no arquivamento
-- volta à versão sem ela.
BEGIN;
DROP FUNCTION IF EXISTS public.catalogo_delivery(uuid);
DROP FUNCTION IF EXISTS public.fn_loja_aberta(uuid, timestamptz);
DROP TABLE IF EXISTS public.delivery_bairros;
DROP TABLE IF EXISTS public.delivery_config;
DELETE FROM public.tenant_modulos WHERE modulo = 'delivery';
ALTER TABLE public.modulos DISABLE TRIGGER USER;
DELETE FROM public.modulos WHERE codigo = 'delivery';
ALTER TABLE public.modulos ENABLE TRIGGER USER;
-- fn_tenant_modulos_iniciais e fn_arquivar_pedidos_finalizados: as versões
-- com 'delivery'/cliente_referencia continuam funcionando sem o módulo; para
-- voltar exatamente, recriar a partir de 20261204120000 e 20261125120000.
COMMIT;
