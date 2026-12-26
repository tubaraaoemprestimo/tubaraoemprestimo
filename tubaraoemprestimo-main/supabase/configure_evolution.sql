-- ==============================================
-- CONFIGURAR EVOLUTION API - TUBARÃO EMPRÉSTIMOS
-- Execute este script no Supabase SQL Editor
-- Última atualização: 22/01/2026
-- ==============================================

UPDATE whatsapp_config
SET 
    api_url = 'https://api.tubaraoemprestimo.com.br',
    api_key = current_setting('app.evolution_api_key'), -- sem padrão: para com erro se não houver SET app.evolution_api_key na mesma sessão
    instance_name = 'tubarao',
    is_connected = false,
    updated_at = NOW()
WHERE id IS NOT NULL;

-- Verificar se atualizou
SELECT * FROM whatsapp_config;

-- ==============================================
-- PRÓXIMOS PASSOS:
-- 1. Acesse o painel admin -> Configurações -> WhatsApp
-- 2. Clique em "Gerar QR Code"
-- 3. Escaneie com o celular
-- 4. Pronto! WhatsApp conectado!
-- ==============================================
