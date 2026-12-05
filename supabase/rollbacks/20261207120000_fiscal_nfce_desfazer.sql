-- Desfaz 20261207120000_fiscal_nfce.sql.
-- ATENÇÃO: apaga documentos fiscais registrados. Antes de usar em produção,
-- exporte os XMLs (Fiscal › Notas fiscais › Exportar) — a guarda é obrigatória.
DROP FUNCTION IF EXISTS public.plataforma_fiscal_salvar(uuid, boolean, numeric, text);
DROP FUNCTION IF EXISTS public.plataforma_fiscal_listar(uuid);
DROP FUNCTION IF EXISTS public.fiscal_resumo(uuid, timestamptz, timestamptz, smallint);
DROP FUNCTION IF EXISTS public.fiscal_meu_status(uuid);
DROP TABLE IF EXISTS public.fiscal_eventos;
DROP TABLE IF EXISTS public.fiscal_documentos;
DROP TABLE IF EXISTS public.produto_fiscal;
DROP TABLE IF EXISTS public.fiscal_segredos;
DROP TABLE IF EXISTS public.fiscal_config;
DROP TABLE IF EXISTS public.fiscal_contratacoes;
DROP FUNCTION IF EXISTS public.fn_fiscal_ativo(uuid);
DROP INDEX IF EXISTS public.sales_pedido_id_idx;
ALTER TABLE public.sales DROP COLUMN IF EXISTS pedido_id;
-- O bucket "fiscal" fica (o Storage não deixa apagar bucket com arquivos).
