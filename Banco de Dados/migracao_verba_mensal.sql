-- =====================================================================
-- Verba aprovada mês a mês
-- (banco CENTRAL — trakeamento_controle)
-- =====================================================================
--
-- Guarda o valor confirmado em cada mês, para a tela "Anúncios > Verba"
-- comparar os meses anteriores. O valor vigente continua em
-- ad_accounts.monthly_fee (migracao_fee_mensal.sql).
--
-- Rode uma vez. O app funciona sem esta tabela, só sem o histórico.
-- =====================================================================

USE `trakeamento_controle`;

CREATE TABLE IF NOT EXISTS `monthly_budgets` (
  `client_db_name` VARCHAR(64)   NOT NULL,
  `mes`            CHAR(7)       NOT NULL,
  `valor`          DECIMAL(12,2) NULL DEFAULT NULL,
  `updated_at`     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
                                 ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`client_db_name`, `mes`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Registra o valor atual como o do mês corrente, para o histórico começar já.
INSERT IGNORE INTO `monthly_budgets` (`client_db_name`, `mes`, `valor`)
SELECT `client_db_name`, DATE_FORMAT(CURDATE(), '%Y-%m'), `monthly_fee`
  FROM `ad_accounts`
 WHERE `monthly_fee` IS NOT NULL
   AND `client_db_name` IS NOT NULL AND `client_db_name` <> '';

-- Conferência:
-- SELECT * FROM monthly_budgets ORDER BY client_db_name, mes;
