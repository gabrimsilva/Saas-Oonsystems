-- Desfaz 20261203120000_pizzaria_categorias.sql: volta as referências para
-- as categorias de produto (sabores ficam sem categoria). Rodar só com confirmação.
BEGIN;
UPDATE public.pizza_sabores SET categoria_id = NULL WHERE categoria_id IS NOT NULL;
DELETE FROM public.pizza_produto_categorias;
ALTER TABLE public.pizza_sabores DROP CONSTRAINT IF EXISTS pizza_sabores_categoria_fk;
ALTER TABLE public.pizza_produto_categorias DROP CONSTRAINT IF EXISTS pizza_produto_categorias_categoria_fk;
DROP TABLE IF EXISTS public.pizza_categorias;
ALTER TABLE public.pizza_sabores
    ADD FOREIGN KEY (categoria_id, estabelecimento_id)
    REFERENCES public.categorias (id, estabelecimento_id) ON DELETE SET NULL (categoria_id);
ALTER TABLE public.pizza_produto_categorias
    ADD FOREIGN KEY (categoria_id, estabelecimento_id)
    REFERENCES public.categorias (id, estabelecimento_id) ON DELETE CASCADE;
COMMIT;
