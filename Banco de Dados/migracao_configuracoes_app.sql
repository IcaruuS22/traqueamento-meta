-- ===================================================================
-- MIGRAÇÃO: configurações do app editáveis pelo administrador
-- Alvo: trakeamento_controle (UMA vez). Nenhum banco de cliente muda.
-- ===================================================================
--
-- Motivo. As URLs dos webhooks do n8n (sincronizar Meta agora e importar
-- histórico de campanhas) viviam só na variável N8N_WEBHOOK_BASE_URL da
-- Vercel. Quando o domínio do n8n mudou, trocar exigia mexer no deploy.
-- Com esta tabela, a tela Configurações > Integrações grava a URL de
-- cada webhook e o app passa a usá-la na hora, sem novo deploy.
--
-- Sem linha gravada, o app continua usando N8N_WEBHOOK_BASE_URL como
-- antes. O token (N8N_WEBHOOK_TOKEN) NÃO vai para cá: segredo continua
-- só nas variáveis de ambiente.
--
-- Segurança da execução: só cria uma tabela nova. Não altera nem apaga
-- dado nenhum. Rodar duas vezes não faz nada (IF NOT EXISTS).
--
-- Como aplicar: cole o arquivo inteiro na aba SQL do phpMyAdmin, ou
--   mysql -u USUARIO -p < migracao_configuracoes_app.sql
-- ===================================================================

CREATE TABLE IF NOT EXISTS trakeamento_controle.app_configuracoes (
  chave          VARCHAR(64)  NOT NULL,
  valor          VARCHAR(500) NULL DEFAULT NULL,
  atualizado_em  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  atualizado_por VARCHAR(255) NULL DEFAULT NULL,
  PRIMARY KEY (chave)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Conferência: deve listar a tabela, vazia.
SELECT * FROM trakeamento_controle.app_configuracoes;
