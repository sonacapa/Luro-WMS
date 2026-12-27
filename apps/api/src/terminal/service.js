// Identificação do terminal que usa o sistema: sai no cabeçalho dos documentos que ele emite. Só o ADM altera.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';

const MAX_LOGO = 600 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const tipoDaImagem = (b) => (b.subarray(0, 8).equals(PNG) ? 'image/png' : b.subarray(0, 3).equals(JPEG) ? 'image/jpeg' : null);
const invalido = (detail) => new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });

// Aceita o CNPJ só com números e o novo, com letras nas 12 primeiras posições. Nos dois o dígito é módulo 11, com o valor do caractere menos 48.
export function cnpjValido(cnpj) {
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj) || /^(.)\1{13}$/.test(cnpj)) return false;
  const digito = (texto) => {
    const soma = [...texto].reverse().reduce((s, c, i) => s + (c.charCodeAt(0) - 48) * (2 + (i % 8)), 0);
    return soma % 11 < 2 ? 0 : 11 - (soma % 11);
  };
  const base = cnpj.slice(0, 12);
  const primeiro = digito(base);
  return cnpj.slice(12) === `${primeiro}${digito(`${base}${primeiro}`)}`;
}

function texto(valor, campo, maximo) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string') throw invalido(`${campo} inválido.`);
  const limpo = valor.replace(/\s+/g, ' ').trim();
  if (limpo.length > maximo) throw invalido(`${campo}: use até ${maximo} caracteres.`);
  return limpo || null;
}

function lerLogo(valor) {
  if (valor === null) return null;
  if (typeof valor !== 'string') throw invalido('Logo inválido.');
  const imagem = Buffer.from(valor, 'base64');
  if (!tipoDaImagem(imagem)) throw invalido('O logo precisa ser uma imagem PNG ou JPG.');
  if (imagem.length > MAX_LOGO) throw invalido('Logo grande demais. Use uma imagem menor.');
  return imagem;
}

// Nulo quando nada foi preenchido: o documento mostra o espaço para o carimbo.
export async function dadosDoTerminal(client = pool) {
  const { rows: [t] } = await client.query('SELECT nome, cnpj, endereco, logo FROM terminal_profile');
  if (!t || !(t.nome || t.cnpj || t.endereco || t.logo)) return null;
  return { ...t, logo: t.logo ? `data:${tipoDaImagem(t.logo)};base64,${t.logo.toString('base64')}` : null };
}

const MAX_DOCAS = 100;
// Nulo: não informado. Lista vazia: o terminal não tem docas.
function lerDocas(valor) {
  if (valor === null) return null;
  if (!Array.isArray(valor) || valor.some((d) => typeof d !== 'string')) throw invalido('Docas inválidas.');
  const docas = [...new Set(valor.map((d) => d.replace(/\s+/g, ' ').trim().toUpperCase()).filter(Boolean))];
  if (docas.length > MAX_DOCAS) throw invalido(`Informe até ${MAX_DOCAS} docas.`);
  if (docas.some((d) => d.length > 20)) throw invalido('O nome de cada doca pode ter até 20 caracteres.');
  return docas;
}

// `logo` e `docas` ausentes mantêm os atuais; logo nulo remove.
export function salvarDadosDoTerminal(corpo, ator) {
  const nome = texto(corpo?.nome, 'Nome', 120);
  const endereco = texto(corpo?.endereco, 'Endereço', 200);
  const cnpj = texto(corpo?.cnpj, 'CNPJ', 24)?.toUpperCase().replace(/[.\-/\s]/g, '') || null;
  if (cnpj && !cnpjValido(cnpj)) throw invalido('CNPJ inválido. Confira os números.');
  const mudaLogo = corpo?.logo !== undefined;
  const logo = mudaLogo ? lerLogo(corpo.logo) : null;
  const mudaDocas = corpo?.docas !== undefined;
  const docas = mudaDocas ? lerDocas(corpo.docas) : null;
  return inTransaction(ator, async (client) => {
    await client.query(
      `INSERT INTO terminal_profile (nome, cnpj, endereco, logo, updated_by, docas) VALUES ($1, $2, $3, $4, $5, $7)
       ON CONFLICT (id) DO UPDATE SET nome = $1, cnpj = $2, endereco = $3, logo = CASE WHEN $6 THEN $4 ELSE terminal_profile.logo END, docas = CASE WHEN $8 THEN $7 ELSE terminal_profile.docas END, updated_by = $5, updated_at = NOW()`,
      [nome, cnpj, endereco, logo, ator.login, mudaLogo, docas, mudaDocas]);
    await auditar(client, 'terminal_profile', 'terminal', 'DADOS_DO_TERMINAL', ator, null, { nome, cnpj, endereco, ...(mudaLogo && { logo: logo ? 'trocado' : 'removido' }), ...(mudaDocas && { docas: docas?.join(', ') || 'terminal sem docas' }) });
    return dadosDoTerminal(client);
  });
}
