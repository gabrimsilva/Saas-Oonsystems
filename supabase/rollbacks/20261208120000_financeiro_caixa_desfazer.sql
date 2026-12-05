-- Desfaz 20261208120000_financeiro_caixa.sql
-- ATENÇÃO: apaga fornecedores, contas a pagar/receber e o histórico de caixas
-- das lojas. Exporte antes se houver dados.

DROP FUNCTION IF EXISTS public.caixa_fechar(UUID, NUMERIC, TEXT);
DROP FUNCTION IF EXISTS public.caixa_movimentar(UUID, TEXT, NUMERIC, TEXT);
DROP FUNCTION IF EXISTS public.caixa_abrir(UUID, NUMERIC, TEXT);
DROP FUNCTION IF EXISTS public.caixa_resumo(UUID);
DROP FUNCTION IF EXISTS public.fn_forma_normalizada(TEXT);
DROP FUNCTION IF EXISTS public.fn_pode_operar_caixa(UUID);
DROP TABLE IF EXISTS public.caixa_movimentos;
DROP TABLE IF EXISTS public.caixa_sessoes;
DROP TABLE IF EXISTS public.caixa_config;

DROP FUNCTION IF EXISTS public.conta_receber_desfazer(UUID);
DROP FUNCTION IF EXISTS public.conta_receber_quitar(UUID, DATE, NUMERIC, VARCHAR);
DROP FUNCTION IF EXISTS public.conta_pagar_desfazer(UUID);
DROP FUNCTION IF EXISTS public.conta_pagar_quitar(UUID, DATE, NUMERIC, VARCHAR);
DROP TABLE IF EXISTS public.contas_receber;
DROP TABLE IF EXISTS public.contas_pagar;
DROP TABLE IF EXISTS public.fornecedores;
DROP FUNCTION IF EXISTS public.fn_financeiro_atualizado();
DROP FUNCTION IF EXISTS public.fn_nome_do_usuario();
DROP FUNCTION IF EXISTS public.fn_financeiro_admin(UUID, TEXT);

DELETE FROM public.plano_modulos WHERE modulo = 'contas_receber';
DELETE FROM public.tenant_modulos WHERE modulo = 'contas_receber';
DELETE FROM public.modulos WHERE codigo = 'contas_receber';

-- Volta a função de módulos iniciais da migration 20261205120000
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
    WHERE ((m.sistema AND m.codigo NOT IN ('pizzaria', 'delivery', 'entregadores', 'complementos')) OR m.codigo IN ('produto', 'usuarios'))
      AND NEW.modalidade = ANY (m.modalidades);
    RETURN NEW;
END;
$$;
