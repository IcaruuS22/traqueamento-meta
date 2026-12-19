-- ============================================================
-- Escolha dos eventos automáticos por site (páginas de vendas)
-- Banco: trakeamento_controle (banco central)
--
-- Guarda, por site, quais eventos automáticos (PageView, ViewContent,
-- Lead, InitiateCheckout) estão DESLIGADOS, separados por vírgula.
-- Vazio/NULL = tudo ligado, como sempre foi. Sem esta coluna o rastreio
-- segue mandando todos; só a tela avisa que a migração precisa rodar.
--
-- Faça um backup antes de rodar. É seguro rodar uma vez só.
-- ============================================================

USE trakeamento_controle;

ALTER TABLE paginas_sites
  ADD COLUMN eventos_desligados VARCHAR(200) NULL
  COMMENT 'Eventos automáticos desligados, separados por vírgula';

-- Conferência: deve listar a coluna eventos_desligados.
SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
  FROM information_schema.COLUMNS
 WHERE TABLE_SCHEMA = 'trakeamento_controle'
   AND TABLE_NAME = 'paginas_sites'
   AND COLUMN_NAME = 'eventos_desligados';
