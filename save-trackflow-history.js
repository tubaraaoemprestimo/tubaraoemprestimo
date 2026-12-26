const { PrismaClient } = require('@prisma/client');
const axios = require('axios');

const { TRACKFLOW_API_TOKEN: TRACKFLOW_TOKEN, ADMIN_USER_ID } = process.env, phones = process.argv.slice(2);
if (!TRACKFLOW_TOKEN || !ADMIN_USER_ID || !phones.length) { console.error('Defina TRACKFLOW_API_TOKEN e ADMIN_USER_ID e passe os telefones: node save-trackflow-history.js <telefone>...'); process.exit(1); }
const prisma = new PrismaClient();
const TRACKFLOW_BASE_URL = 'https://apis.trackflow.services/api';

async function queryAndSave(phone) {
  try {
    console.log(`\n🔍 Consultando ${phone}...`);

    // Consultar TrackFlow API - endpoint correto é GET /contatos?telefone=
    const response = await axios.get(`${TRACKFLOW_BASE_URL}/contatos`, {
      params: { telefone: phone },
      headers: {
        'Authorization': `Bearer ${TRACKFLOW_TOKEN}`,
        'Content-Type': 'application/json'
      },
      timeout: 30000
    });

    console.log(`✅ Dados recebidos para ${phone}`);

    // Salvar no banco
    const saved = await prisma.trackFlowQuery.create({
      data: {
        apiType: 'contatos',
        queryParams: { telefone: phone },
        response: response.data,
        success: true,
        userId: ADMIN_USER_ID
      }
    });

    console.log(`💾 Salvo no histórico - ID: ${saved.id}`);
    console.log(`📊 CPF: ${response.data.cpf || 'N/A'}`);
    console.log(`👤 Nome: ${response.data.nome || 'N/A'}`);

    return saved;
  } catch (error) {
    console.error(`❌ Erro ao consultar ${phone}:`, error.message);

    // Salvar erro no banco
    await prisma.trackFlowQuery.create({
      data: {
        apiType: 'contatos',
        queryParams: { telefone: phone },
        response: { error: error.message },
        success: false,
        errorMsg: error.message,
        userId: ADMIN_USER_ID
      }
    });

    return null;
  }
}

async function main() {
  for (const phone of phones) {
    await queryAndSave(phone);
    await new Promise(resolve => setTimeout(resolve, 2000)); // 2s delay entre consultas
  }

  console.log('\n✅ Processo concluído!');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
