'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/guard';
import { ACOES, registraAuditoria } from '@/lib/audit';
import {
  buscaAdAccount,
  buscaProdutosDoCliente,
  conflitoDeAdAccount,
  criaAdAccount,
  crmAccountEmUso,
  removeAdAccount,
  salvaCampoValorCrm,
  salvaCrmCliente,
  salvaPixelDataset,
  salvaProdutos,
  salvaSubdominioKommo,
} from '@/lib/db/cliente';
import { apagaBancoDoCliente, criaBancoDoCliente } from '@/lib/db/provisiona';
import { registraVerbaDoMes, salvaInvestimentoMensal } from '@/lib/db/orcamento';
import { hojeEmSaoPaulo } from '@/lib/db/painel-clientes';
import { criaSite, faltaColunaRolagem, limpaCacheDeSites } from '@/lib/db/paginas-sites';
import { lacunaDeEsquema } from '@/lib/db/pool';
import { buscaConfigWhatsapp, salvaConfigWhatsapp } from '@/lib/db/whatsapp';
import { confirmacaoDeExclusaoBate, geraNomeBanco } from '@/lib/nomes-banco';
import {
  ROTULO_PRODUTO,
  ehProduto,
  normalizaProdutos,
  serializaProdutos,
  type Produto,
} from '@/lib/produtos';
import {
  leDadosDosProdutos,
  soOSubdominio,
  subdominioKommoValido,
  type DadosDosProdutos,
} from '@/lib/produtos-form';
import { ROLAGEM_PADRAO } from '@/lib/paginas-rolagem';
import type { EstadoFormulario } from '@/lib/auth/actions';

/**
 * Cadastro de cliente novo — porte do formulário `novo-cliente-form.html`
 * mais o workflow "Cria Cliente - Formulário".
 *
 * O que mudou em relação ao fluxo antigo, de propósito:
 *
 *  - o formulário antigo exigia CRM (Kommo) e ao menos um mapeamento de
 *    evento no próprio cadastro. Cliente que só usa WhatsApp não tem
 *    conta de CRM, e os mapeamentos hoje têm tela própria ("Configuração
 *    de eventos"), com edição e exclusão. Exigir os dois na criação
 *    obrigava a inventar dado para poder cadastrar;
 *  - o cadastro começa pela escolha dos produtos (Página de vendas,
 *    Formulários Instantâneos, WhatsApp) e só pede os dados deles; os
 *    outros entram depois por `acaoAdicionarProduto`;
 *  - o disparo ficava aberto na internet, com o formulário HTML chamando
 *    o webhook direto. Aqui é Server Action atrás de `requireAdmin()`.
 */

const schema = z.object({
  account_name: z.string().trim().min(2, 'Nome do cliente é obrigatório').max(255),
  ad_account_id: z
    .string()
    .trim()
    .min(1, 'ID da conta de anúncios é obrigatório')
    .max(255)
    .transform((v) => v.replace(/^act_/i, '')),
  meta_pixel_dataset_id: z.string().trim().min(1, 'ID do pixel/dataset é obrigatório').max(255),
  meta_access_token: z.string().trim().min(20, 'Token da Meta parece curto demais').max(512),
  content_category: z.string().trim().max(255).optional(),
});

const MSG_SEM_COLUNA_PRODUTOS =
  'A lista de produtos não foi gravada: o banco central ainda não tem a coluna. Rode ' +
  '"Banco de Dados/migracao_produtos_cliente.sql"; até lá, a lista de clientes deduz os ' +
  'produtos pelo que está cadastrado.';

/**
 * Site criado junto com o cliente (ou com o produto Página de vendas):
 * já nasce com o ViewContent por rolagem no padrão. Antes de
 * `migracao_paginas_viewcontent.sql` rodar, nasce com ele desligado em vez
 * de não nascer — dá para ligar depois em Editar site.
 */
async function criaSiteDoCadastro(
  clientDb: string,
  site: { nome: string; dominios: string[] },
): Promise<number> {
  try {
    return await criaSite(clientDb, { ...site, ativo: true, viewcontent_rolagem: ROLAGEM_PADRAO });
  } catch (erro) {
    if (!faltaColunaRolagem(erro)) throw erro;
    return criaSite(clientDb, { ...site, ativo: true, viewcontent_rolagem: 0 });
  }
}

/** Onde terminar a configuração de cada produto escolhido. */
function proximosPassos(clientDb: string, dados: DadosDosProdutos): string[] {
  const banco = encodeURIComponent(clientDb);
  const passos: string[] = [];
  if (dados.landing_page) {
    passos.push(`Página de vendas: copie a tag e os webhooks em /app/${banco}/paginas/config.`);
  }
  if (dados.formularios) {
    passos.push(`Formulários: mapeie as etapas do Kommo em /app/${banco}/formularios/config.`);
  }
  if (dados.whatsapp) {
    passos.push(
      dados.whatsapp.via === 'evolution'
        ? `WhatsApp: conecte pelo QR Code da Evolution em /app/${banco}/whatsapp.`
        : `WhatsApp: confira o pixel de mensagens em /app/${banco}/whatsapp.`,
    );
  }
  return passos;
}

export async function acaoCriarCliente(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const admin = await requireAdmin();

  const produtos = normalizaProdutos(form.getAll('produtos'));
  if (!produtos.length) return { erro: 'Escolha ao menos um produto para este cliente.' };

  const parsed = schema.safeParse({
    account_name: form.get('account_name'),
    ad_account_id: form.get('ad_account_id'),
    meta_pixel_dataset_id: form.get('meta_pixel_dataset_id'),
    meta_access_token: form.get('meta_access_token'),
    content_category: form.get('content_category') || undefined,
  });
  if (!parsed.success) {
    return { erro: parsed.error.issues[0]?.message ?? 'Dados inválidos' };
  }
  const dados = parsed.data;

  // Tudo validado antes de criar o banco: erro no domínio do site
  // descoberto depois do CREATE DATABASE deixaria um banco vazio para trás.
  const lidos = leDadosDosProdutos(form, produtos);
  if ('erro' in lidos) return { erro: lidos.erro };
  const doProduto = lidos.dados;

  const crmAccountId = doProduto.formularios?.crm_account_id ?? null;
  const clientDb = geraNomeBanco(dados.account_name, crmAccountId);

  const conflito = await conflitoDeAdAccount({
    ad_account_id: dados.ad_account_id,
    crm_account_id: crmAccountId,
    client_db_name: clientDb,
  });
  if (conflito) return { erro: conflito };

  // Dois passos, sem transação possível entre eles: DDL faz commit
  // implícito. Se o segundo falhar, o banco fica criado e vazio — repetir
  // o cadastro com os mesmos dados o reaproveita, então a mensagem de
  // erro precisa dizer em qual passo parou, e não só "deu erro".
  try {
    await criaBancoDoCliente(clientDb);
  } catch (erro) {
    console.error('[clientes] falha ao criar o banco', clientDb, erro);
    await registraAuditoria({
      userId: admin.id,
      userEmail: admin.email,
      acao: ACOES.CLIENTE_CRIADO,
      clientDb,
      detalhe: { passo: 'banco', ok: false },
    });
    return {
      erro:
        `Não foi possível criar o banco \`${clientDb}\`. O cliente NÃO foi cadastrado; ` +
        'confira o log do servidor e tente de novo com os mesmos dados.',
    };
  }

  let produtosGravados = false;
  try {
    ({ produtosGravados } = await criaAdAccount({
      account_name: dados.account_name,
      ad_account_id: dados.ad_account_id,
      crm_account_id: crmAccountId,
      meta_pixel_dataset_id: dados.meta_pixel_dataset_id,
      meta_access_token: dados.meta_access_token,
      kommo_access_token: doProduto.formularios?.kommo_access_token ?? null,
      kommo_subdomain: doProduto.formularios?.kommo_subdomain ?? null,
      content_category: dados.content_category ?? null,
      produtos: serializaProdutos(produtos),
      client_db_name: clientDb,
    }));
  } catch (erro) {
    console.error('[clientes] banco criado mas catálogo não registrou', clientDb, erro);
    await registraAuditoria({
      userId: admin.id,
      userEmail: admin.email,
      acao: ACOES.CLIENTE_CRIADO,
      clientDb,
      detalhe: { passo: 'catalogo', ok: false },
    });
    return {
      erro:
        `O banco \`${clientDb}\` foi criado, mas o registro em ad_accounts falhou. ` +
        'Repetir o cadastro com os mesmos dados reaproveita o banco já criado.',
    };
  }

  // Daqui em diante o cliente existe. Site e WhatsApp são passos
  // seguintes: se um falhar, o cadastro fica e a mensagem diz onde
  // terminar, em vez de devolver erro para um cliente que já entrou.
  const avisos: string[] = [];
  let siteId: number | null = null;

  if (doProduto.landing_page) {
    try {
      siteId = await criaSiteDoCadastro(clientDb, doProduto.landing_page);
    } catch (erro) {
      if (lacunaDeEsquema(erro)) {
        avisos.push('O site não foi criado: rode "Banco de Dados/migracao_paginas_central.sql".');
      } else {
        console.error('[clientes] cliente criado mas o site falhou', clientDb, erro);
        avisos.push('O site não foi criado; cadastre-o em Página de vendas › Configuração.');
      }
    }
  }

  if (doProduto.whatsapp?.via === 'cloud') {
    try {
      await salvaConfigWhatsapp(clientDb, {
        cloud_phone_number_id: doProduto.whatsapp.cloud_phone_number_id,
        cloud_waba_id: doProduto.whatsapp.cloud_waba_id,
        cloud_access_token: doProduto.whatsapp.cloud_access_token,
        meta_test_event_code: null,
      });
    } catch (erro) {
      console.error('[clientes] cliente criado mas a conexão do WhatsApp falhou', clientDb, erro);
      avisos.push('A conexão do WhatsApp não foi salva; configure-a na tela Conexão do WhatsApp.');
    }
  }

  if (!produtosGravados) avisos.push(MSG_SEM_COLUNA_PRODUTOS);

  // Nenhum token entra no detalhe da auditoria: o log é lido por gente,
  // e credencial de terceiro não entra nele.
  await registraAuditoria({
    userId: admin.id,
    userEmail: admin.email,
    acao: ACOES.CLIENTE_CRIADO,
    clientDb,
    detalhe: {
      passo: 'concluido',
      ok: true,
      account_name: dados.account_name,
      ad_account_id: dados.ad_account_id,
      com_crm: Boolean(crmAccountId),
      produtos,
      produtos_gravados: produtosGravados,
      site_id: siteId,
      whatsapp_via: doProduto.whatsapp?.via ?? null,
      avisos: avisos.length,
    },
  });

  revalidatePath('/app');
  revalidatePath('/admin/clientes');
  return {
    sucesso: [
      `Cliente "${dados.account_name}" criado com ${produtos.map((p) => ROTULO_PRODUTO[p]).join(', ')}.`,
      `Banco: ${clientDb}.`,
      ...proximosPassos(clientDb, doProduto),
      ...avisos.map((a) => `Atenção: ${a}`),
    ].join(' '),
  };
}

/**
 * Tira um produto do cliente. Só muda a lista que decide o que aparece no
 * painel: conta do Kommo, conexão de WhatsApp, sites e histórico ficam
 * gravados, e a coleta continua. A lista não pode ficar vazia, porque
 * vazio significa "não definido" e voltaria a ser deduzida do cadastro.
 */
export async function acaoRemoverProduto(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const admin = await requireAdmin();

  const parsed = schemaAdicionarProduto.safeParse({
    client_db: form.get('client_db'),
    produto: form.get('produto'),
  });
  if (!parsed.success) return { erro: parsed.error.issues[0]?.message ?? 'Dados inválidos' };
  const produto = parsed.data.produto as Produto;
  const rotulo = ROTULO_PRODUTO[produto];

  const conta = await buscaAdAccount(parsed.data.client_db);
  if (!conta) return { erro: 'Cliente não encontrado no catálogo.' };
  const banco = conta.client_db_name;

  const atual = await buscaProdutosDoCliente(banco);
  if (!atual.produtos.includes(produto)) return { erro: `${rotulo} não está ativo para este cliente.` };
  const novos = atual.produtos.filter((p) => p !== produto);
  if (!novos.length) return { erro: 'O cliente precisa de ao menos um produto.' };

  try {
    await salvaProdutos(banco, novos);
  } catch (erro) {
    if (lacunaDeEsquema(erro)) return { erro: MSG_SEM_COLUNA_PRODUTOS };
    console.error('[clientes] falha ao remover produto', banco, produto, erro);
    return { erro: `Não foi possível remover ${rotulo}.` };
  }

  await registraAuditoria({
    userId: admin.id,
    userEmail: admin.email,
    acao: ACOES.CLIENTE_PRODUTO_REMOVIDO,
    clientDb: banco,
    detalhe: { produto, produtos: novos },
  });

  revalidatePath('/app', 'layout');
  revalidatePath('/admin', 'layout');
  return { sucesso: `${rotulo} removido do painel deste cliente.` };
}

/**
 * Produto adicionado a um cliente que já existe.
 *
 * Pede os mesmos dados iniciais do cadastro (`leDadosDosProdutos`) e só
 * marca o produto como ativo depois de gravar o que ele precisa: conta
 * do Kommo, site ou conexão do WhatsApp. Se a gravação falhar, a lista
 * de produtos não muda.
 */
const schemaAdicionarProduto = z.object({
  client_db: z.string().trim().min(1, 'Cliente não informado').max(64),
  produto: z.string().trim().refine(ehProduto, 'Produto desconhecido.'),
});

export async function acaoAdicionarProduto(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const admin = await requireAdmin();

  const parsed = schemaAdicionarProduto.safeParse({
    client_db: form.get('client_db'),
    produto: form.get('produto'),
  });
  if (!parsed.success) return { erro: parsed.error.issues[0]?.message ?? 'Dados inválidos' };
  const produto = parsed.data.produto as Produto;
  const rotulo = ROTULO_PRODUTO[produto];

  const conta = await buscaAdAccount(parsed.data.client_db);
  if (!conta) return { erro: 'Cliente não encontrado no catálogo.' };
  const banco = conta.client_db_name;

  const atual = await buscaProdutosDoCliente(banco);
  if (atual.produtos.includes(produto)) return { erro: `${rotulo} já está ativo para este cliente.` };

  const lidos = leDadosDosProdutos(form, [produto]);
  if ('erro' in lidos) return { erro: lidos.erro };
  const { formularios, landing_page, whatsapp } = lidos.dados;

  let siteId: number | null = null;
  try {
    if (formularios) {
      const dono = await crmAccountEmUso(formularios.crm_account_id, banco);
      if (dono) {
        return { erro: `A conta ${formularios.crm_account_id} do Kommo já pertence ao cliente "${dono}".` };
      }
      await salvaCrmCliente(banco, formularios);
    }
    if (landing_page) {
      siteId = await criaSiteDoCadastro(banco, landing_page);
    }
    if (whatsapp?.via === 'cloud') {
      // O código de teste da Meta mora em ad_accounts e a gravação da
      // conexão o sobrescreve: repassar o atual evita apagar um teste em
      // andamento só por ter ligado o WhatsApp.
      const config = await buscaConfigWhatsapp(banco);
      await salvaConfigWhatsapp(banco, {
        cloud_phone_number_id: whatsapp.cloud_phone_number_id,
        cloud_waba_id: whatsapp.cloud_waba_id,
        cloud_access_token: whatsapp.cloud_access_token,
        meta_test_event_code: config.meta_test_event_code,
      });
    }
  } catch (erro) {
    if (lacunaDeEsquema(erro)) {
      return {
        erro:
          `O banco central ainda não tem o que ${rotulo} precisa. ` +
          'Rode "npm run db:analise" para ver qual migração falta. O produto não foi adicionado.',
      };
    }
    console.error('[clientes] falha ao adicionar produto', banco, produto, erro);
    return { erro: `Não foi possível adicionar ${rotulo}. O produto não foi marcado como ativo.` };
  }

  const novos = normalizaProdutos([...atual.produtos, produto]);
  let listaGravada = true;
  let aviso = '';
  try {
    await salvaProdutos(banco, novos);
  } catch (erro) {
    listaGravada = false;
    if (lacunaDeEsquema(erro)) {
      aviso = MSG_SEM_COLUNA_PRODUTOS;
    } else {
      console.error('[clientes] dados do produto gravados mas a lista falhou', banco, erro);
      aviso = 'Os dados foram gravados, mas a lista de produtos não. Tente adicionar de novo.';
    }
  }

  await registraAuditoria({
    userId: admin.id,
    userEmail: admin.email,
    acao: ACOES.CLIENTE_PRODUTO_ADICIONADO,
    clientDb: banco,
    detalhe: {
      produto,
      produtos: novos,
      lista_gravada: listaGravada,
      site_id: siteId,
      whatsapp_via: whatsapp?.via ?? null,
      crm_account_id: formularios?.crm_account_id ?? null,
    },
  });

  revalidatePath('/admin/clientes');
  revalidatePath(`/app/${encodeURIComponent(banco)}/paginas/config`);
  revalidatePath(`/app/${encodeURIComponent(banco)}/whatsapp`);
  return {
    sucesso: [`${rotulo} adicionado.`, ...proximosPassos(banco, lidos.dados), aviso ? `Atenção: ${aviso}` : '']
      .filter(Boolean)
      .join(' '),
  };
}

/**
 * Exclusão de cliente. Definitiva, sem lixeira e sem desfazer.
 *
 * Some tudo do cliente de uma vez: o banco `cliente_*` inteiro (leads,
 * conversas, mensagens, campanhas, eventos, mapeamentos) e o registro no
 * catálogo central, com os vínculos de usuário, a conexão de WhatsApp e
 * as preferências de métrica. Não existe backup automático — quem quiser
 * guardar precisa ter feito o dump antes.
 *
 * Por isso o campo de confirmação: o administrador digita o nome do
 * cliente, e nada acontece enquanto o texto não bater. Clique errado não
 * apaga cliente nenhum.
 *
 * A ordem é a inversa da criação, pelo mesmo motivo dela: catálogo
 * primeiro, banco depois. Linha no catálogo apontando para um banco que
 * não existe mais quebraria todas as telas daquele cliente; banco órfão,
 * sem linha no catálogo, é inerte — nenhuma tela chega nele, e ele pode
 * ser apagado à mão depois.
 */
const schemaExclusao = z.object({
  client_db: z.string().trim().min(1, 'Cliente não informado').max(64),
  confirmacao: z.string().trim().max(255),
});

export async function acaoExcluirCliente(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const admin = await requireAdmin();

  const parsed = schemaExclusao.safeParse({
    client_db: form.get('client_db'),
    confirmacao: form.get('confirmacao'),
  });
  if (!parsed.success) return { erro: parsed.error.issues[0]?.message ?? 'Dados inválidos' };

  // O nome do banco usado daqui em diante é o do catálogo, nunca o que
  // veio do formulário — mesma regra do guard de cliente.
  const conta = await buscaAdAccount(parsed.data.client_db);
  if (!conta) return { erro: 'Cliente não encontrado no catálogo.' };

  if (!confirmacaoDeExclusaoBate(parsed.data.confirmacao, [conta.account_name, conta.client_db_name])) {
    return {
      erro: `A confirmação não bate. Digite exatamente "${conta.account_name}" para excluir: nada foi apagado.`,
    };
  }

  let removidos: { vinculos: number; preferencias: number; whatsapp: number; paginas: number };
  try {
    removidos = await removeAdAccount(conta.client_db_name);
  } catch (erro) {
    console.error('[clientes] falha ao remover do catálogo', conta.client_db_name, erro);
    return {
      erro:
        'Não foi possível remover o cliente do catálogo. Nada foi apagado. ' +
        'confira o log do servidor e tente de novo.',
    };
  }

  // Daqui em diante o cliente já sumiu do painel. Se o DROP falhar, o
  // que resta é um banco órfão ocupando disco: é aviso, não erro.
  let bancoApagado = true;
  let aviso = '';
  try {
    await apagaBancoDoCliente(conta.client_db_name);
  } catch (erro) {
    console.error('[clientes] catálogo limpo mas o DROP DATABASE falhou', conta.client_db_name, erro);
    bancoApagado = false;
    aviso =
      ` Atenção: o banco \`${conta.client_db_name}\` continua no servidor: ` +
      'o cliente já saiu do painel, mas os dados só somem com um DROP DATABASE manual.';
  }

  await registraAuditoria({
    userId: admin.id,
    userEmail: admin.email,
    acao: ACOES.CLIENTE_EXCLUIDO,
    clientDb: conta.client_db_name,
    detalhe: {
      account_name: conta.account_name,
      ad_account_id: conta.ad_account_id,
      banco_apagado: bancoApagado,
      vinculos_removidos: removidos.vinculos,
      whatsapp_removido: removidos.whatsapp > 0,
      sites_removidos: removidos.paginas,
    },
  });

  revalidatePath('/app');
  revalidatePath('/admin/clientes');
  return {
    sucesso:
      `Cliente "${conta.account_name}" excluído em definitivo.` +
      (removidos.vinculos > 0
        ? ` ${removidos.vinculos} ${removidos.vinculos === 1 ? 'usuário perdeu o vínculo' : 'usuários perderam o vínculo'}.`
        : '') +
      aviso,
  };
}

/**
 * Investimento (budget) mensal combinado com o cliente.
 *
 * Fica com o administrador, e não na tela de métricas do cliente, porque
 * é dado comercial: quem olha o painel precisa ver o teto e o ritmo, mas
 * mudar o teto é decisão de contrato. Campo vazio limpa o valor — cliente
 * sem investimento combinado volta ao indicador neutro.
 */
const schemaInvestimento = z.object({
  client_db: z.string().trim().min(1).max(64),
  monthly_fee: z
    .string()
    .trim()
    .max(20)
    // Aceita "3.500,00" e "3500.00": o campo é digitado por pessoa, e o
    // separador varia com o teclado e com o hábito de quem digita.
    .transform((v) => v.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')),
});

export async function acaoSalvarInvestimentoMensal(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const admin = await requireAdmin();

  const parsed = schemaInvestimento.safeParse({
    client_db: form.get('client_db'),
    monthly_fee: form.get('monthly_fee') ?? '',
  });
  if (!parsed.success) return { erro: 'Dados inválidos' };

  const conta = await buscaAdAccount(parsed.data.client_db);
  if (!conta) return { erro: 'Cliente não encontrado no catálogo.' };

  const bruto = parsed.data.monthly_fee;
  let investimento: number | null = null;
  if (bruto !== '') {
    const numero = Number(bruto);
    if (!Number.isFinite(numero) || numero < 0) {
      return { erro: 'Informe um valor em números, como 3500 ou 3500,00.' };
    }
    investimento = numero > 0 ? Math.round(numero * 100) / 100 : null;
  }

  try {
    await salvaInvestimentoMensal(conta.client_db_name, investimento);
    await registraVerbaDoMes(conta.client_db_name, hojeEmSaoPaulo().slice(0, 7), investimento);
  } catch (erro) {
    const lacuna = lacunaDeEsquema(erro);
    if (lacuna) {
      return {
        erro:
          'O banco central ainda não tem a coluna do investimento mensal. ' +
          'Rode "Banco de Dados/migracao_fee_mensal.sql" e tente de novo.',
      };
    }
    console.error('[clientes] falha ao salvar o investimento mensal', conta.client_db_name, erro);
    return { erro: 'Não foi possível salvar o investimento mensal.' };
  }

  await registraAuditoria({
    userId: admin.id,
    userEmail: admin.email,
    acao: ACOES.CLIENTE_FEE_ALTERADO,
    clientDb: conta.client_db_name,
    detalhe: { monthly_fee: investimento },
  });

  const base = `/app/${encodeURIComponent(conta.client_db_name)}`;
  revalidatePath('/admin/clientes');
  revalidatePath('/app');
  revalidatePath(`${base}/visao-geral`);
  revalidatePath(`${base}/campanhas/verba`);
  return {
    sucesso:
      investimento === null
        ? 'Investimento mensal removido.'
        : `Investimento mensal salvo: ${investimento.toFixed(2)}.`,
  };
}

/**
 * Campo do Kommo que guarda o valor do negócio, por cliente.
 *
 * Vale o rótulo exato do campo personalizado ("Valor do contrato") ou o
 * id numérico dele. O id é o preferível: o rótulo muda no dia em que
 * alguém renomeia o campo no Kommo, e aí o valor volta a não ser lido.
 * Campo vazio remove a configuração e o fluxo volta a procurar pelos
 * rótulos conhecidos.
 */
const schemaCampoValorCrm = z.object({
  client_db: z.string().trim().min(1).max(64),
  crm_value_field: z.string().trim().max(120),
});

export async function acaoSalvarCampoValorCrm(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const admin = await requireAdmin();

  const parsed = schemaCampoValorCrm.safeParse({
    client_db: form.get('client_db'),
    crm_value_field: form.get('crm_value_field') ?? '',
  });
  if (!parsed.success) return { erro: 'Dados inválidos' };

  const conta = await buscaAdAccount(parsed.data.client_db);
  if (!conta) return { erro: 'Cliente não encontrado no catálogo.' };

  const campo = parsed.data.crm_value_field === '' ? null : parsed.data.crm_value_field;

  try {
    await salvaCampoValorCrm(conta.client_db_name, campo);
  } catch (erro) {
    if (lacunaDeEsquema(erro)) {
      return {
        erro:
          'O banco central ainda não tem a coluna do campo de valor do CRM. ' +
          'Rode "Banco de Dados/migracao_crm_value_field.sql" e tente de novo.',
      };
    }
    console.error('[clientes] falha ao salvar o campo de valor do CRM', conta.client_db_name, erro);
    return { erro: 'Não foi possível salvar o campo de valor do CRM.' };
  }

  await registraAuditoria({
    userId: admin.id,
    userEmail: admin.email,
    acao: ACOES.CLIENTE_CAMPO_VALOR_ALTERADO,
    clientDb: conta.client_db_name,
    detalhe: { crm_value_field: campo },
  });

  revalidatePath('/admin/clientes');
  return {
    sucesso:
      campo === null
        ? 'Configuração removida. O valor volta a ser procurado pelos rótulos conhecidos.'
        : `Campo do valor salvo: ${campo}. Vale para os próximos eventos.`,
  };
}

/**
 * Subdomínio do Kommo do cliente — o "minhaempresa" de
 * https://minhaempresa.kommo.com.
 *
 * O fluxo de eventos recebe isso dentro do webhook; a automação que
 * sincroniza os perdidos roda por agenda e não tem webhook, então
 * precisa do subdomínio gravado. Em branco, ela apenas pula o cliente.
 */
const schemaSubdominioKommo = z.object({
  client_db: z.string().trim().min(1).max(64),
  kommo_subdomain: z.string().trim().max(120),
});

export async function acaoSalvarSubdominioKommo(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const admin = await requireAdmin();

  const parsed = schemaSubdominioKommo.safeParse({
    client_db: form.get('client_db'),
    kommo_subdomain: form.get('kommo_subdomain') ?? '',
  });
  if (!parsed.success) return { erro: 'Dados inválidos' };

  const conta = await buscaAdAccount(parsed.data.client_db);
  if (!conta) return { erro: 'Cliente não encontrado no catálogo.' };

  const bruto = soOSubdominio(parsed.data.kommo_subdomain);
  if (bruto !== '' && !subdominioKommoValido(bruto)) {
    return {
      erro: 'Subdomínio inválido. Use só o nome da conta, como "minhaempresa".',
    };
  }
  const subdominio = bruto === '' ? null : bruto;

  try {
    await salvaSubdominioKommo(conta.client_db_name, subdominio);
  } catch (erro) {
    if (lacunaDeEsquema(erro)) {
      return {
        erro:
          'O banco central ainda não tem a coluna do subdomínio do Kommo. ' +
          'Rode "Banco de Dados/migracao_kommo_subdominio.sql" e tente de novo.',
      };
    }
    console.error('[clientes] falha ao salvar o subdomínio do Kommo', conta.client_db_name, erro);
    return { erro: 'Não foi possível salvar o subdomínio do Kommo.' };
  }

  await registraAuditoria({
    userId: admin.id,
    userEmail: admin.email,
    acao: ACOES.CLIENTE_SUBDOMINIO_KOMMO_ALTERADO,
    clientDb: conta.client_db_name,
    detalhe: { kommo_subdomain: subdominio },
  });

  revalidatePath('/admin/clientes');
  return {
    sucesso:
      subdominio === null
        ? 'Subdomínio removido. A automação de perdidos vai pular este cliente.'
        : `Subdomínio salvo: ${subdominio}.kommo.com`,
  };
}

/**
 * Troca do pixel/dataset da Meta de um cliente já cadastrado.
 *
 * Antes só dava para definir o pixel na criação; um ID errado exigia SQL
 * direto no banco central. A troca vale para todos os produtos do cliente
 * de uma vez, porque todos leem a mesma coluna.
 */
const schemaPixel = z.object({
  client_db: z.string().trim().min(1).max(64),
  meta_pixel_dataset_id: z
    .string()
    .transform((v) => v.replace(/\s+/g, ''))
    .pipe(z.string().regex(/^\d{6,20}$/, 'O ID do pixel tem só números, como 851293484396043.')),
});

export async function acaoSalvarPixelCliente(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const admin = await requireAdmin();

  const parsed = schemaPixel.safeParse({
    client_db: form.get('client_db'),
    meta_pixel_dataset_id: form.get('meta_pixel_dataset_id') ?? '',
  });
  if (!parsed.success) return { erro: parsed.error.issues[0]?.message ?? 'Dados inválidos' };

  const conta = await buscaAdAccount(parsed.data.client_db);
  if (!conta) return { erro: 'Cliente não encontrado no catálogo.' };

  const anterior = conta.meta_pixel_dataset_id;
  const novo = parsed.data.meta_pixel_dataset_id;
  if (anterior === novo) return { sucesso: 'O pixel já é este.' };

  try {
    const gravou = await salvaPixelDataset(conta.client_db_name, novo);
    if (!gravou) return { erro: 'Cliente não encontrado no catálogo.' };
  } catch (erro) {
    console.error('[clientes] falha ao salvar o pixel', conta.client_db_name, erro);
    return { erro: 'Não foi possível salvar o pixel.' };
  }

  limpaCacheDeSites();

  await registraAuditoria({
    userId: admin.id,
    userEmail: admin.email,
    acao: ACOES.CLIENTE_PIXEL_ALTERADO,
    clientDb: conta.client_db_name,
    detalhe: { anterior, novo },
  });

  const base = `/app/${encodeURIComponent(conta.client_db_name)}`;
  revalidatePath('/admin/clientes');
  revalidatePath(`${base}/paginas/config`);
  revalidatePath(`${base}/whatsapp`);
  return {
    sucesso:
      `Pixel salvo: ${novo}. A tag dos sites passa a usar o novo em até 5 minutos ` +
      '(cache do navegador e do servidor).',
  };
}
