-- ============================================================
-- Eventos personalizados das páginas de vendas
-- Banco: trakeamento_controle (banco central)
--
-- Guarda, por site, a lista de eventos que o administrador montou na
-- tela "Página de vendas › Configuração" (JSON). Sem esta coluna, o
-- rastreio segue funcionando com os eventos automáticos; só a tela de
-- eventos personalizados avisa que a migração precisa rodar.
--
-- Faça um backup antes de rodar. É seguro rodar uma vez só.
-- ============================================================

USE trakeamento_controle;

ALTER TABLE paginas_sites
  ADD COLUMN eventos_custom TEXT NULL
  COMMENT 'JSON: [{nome, gatilho, alvo}] — eventos personalizados da página';

-- Conferência: deve listar a coluna eventos_custom.
SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
  FROM information_schema.COLUMNS
 WHERE TABLE_SCHEMA = 'trakeamento_controle'
   AND TABLE_NAME = 'paginas_sites'
   AND COLUMN_NAME = 'eventos_custom';
