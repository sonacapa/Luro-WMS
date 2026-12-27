// Relatórios que a pessoa monta: escolhe assunto, colunas, período e filtros. Só leitura.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { ASSUNTOS } from './assuntos.js';

export const POR_PAGINA = 500;
const MAX_GRUPOS = 1000;
const MAX_COLUNAS = 30;
const MAX_FILTROS = 10;
const MAX_TEXTO = 80;
const TEMPO_MAXIMO = '20s';
const FUSO = "AT TIME ZONE 'America/Sao_Paulo'";
const TOTAL = '_registros';

const invalido = (detail) => new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });
const lista = (v) => (Array.isArray(v) ? v : []);
const ehDia = (v) => typeof v === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

export const assuntos = () => Object.entries(ASSUNTOS).map(([id, { nome, linha, periodo, exigePeriodo = false, padrao, colunas }]) => ({
  id, nome, linha, periodo, exigePeriodo, padrao, colunas: Object.entries(colunas).map(([c, { nome: n, tipo, nomes }]) => ({ id: c, nome: n, tipo, nomes })),
}));

// Cada tipo aceita só estas comparações. O valor vai sempre por parâmetro.
const COMPARA = {
  texto: {
    contem: (c, p) => `${c} ILIKE ${p('texto')}`, igual: (c, p) => `UPPER(${c}) = UPPER(${p('exato')})`,
  },
  opcao: { igual: (c, p) => `${c} = ${p('exato')}`, diferente: (c, p) => `${c} IS DISTINCT FROM ${p('exato')}` },
  numero: { igual: (c, p) => `${c} = ${p('numero')}`, maior: (c, p) => `${c} >= ${p('numero')}`, menor: (c, p) => `${c} <= ${p('numero')}` },
  sim: { igual: (c, p) => `COALESCE(${c}, FALSE) = ${p('sim')}` },
  quando: {}, dia: {},
};
const VAZIO = { vazio: (c) => `(${c} IS NULL OR ${c}::text = '')`, preenchido: (c) => `(${c} IS NOT NULL AND ${c}::text <> '')` };

function valorDe(tipo, valor, nome) {
  if (tipo === 'sim') return valor === true || valor === 'true';
  if (tipo === 'numero') {
    const n = typeof valor === 'string' && valor.trim() ? Number(valor.replace(',', '.')) : valor;
    if (typeof n !== 'number' || !Number.isFinite(n)) throw invalido(`Informe um número no filtro ${nome}.`);
    return n;
  }
  const t = typeof valor === 'string' ? valor.trim().slice(0, MAX_TEXTO) : '';
  if (!t) throw invalido(`Preencha o filtro ${nome}.`);
  return tipo === 'texto' ? `%${t.replace(/[\\%_]/g, '\\$&')}%` : t;
}

export function montar(corpo) {
  if (!Object.hasOwn(ASSUNTOS, corpo?.assunto ?? '')) throw invalido('Escolha o assunto do relatório.');
  const a = ASSUNTOS[corpo.assunto];
  const coluna = (id) => {
    if (typeof id !== 'string' || !Object.hasOwn(a.colunas, id)) throw invalido('Coluna desconhecida neste assunto.');
    return a.colunas[id];
  };
  const ids = [...new Set(lista(corpo.colunas))];
  const somas = corpo.resumo ? [...new Set(lista(corpo.somas))] : [];
  if (ids.length === 0) throw invalido('Escolha pelo menos uma coluna.');
  if (ids.length > MAX_COLUNAS) throw invalido(`Escolha até ${MAX_COLUNAS} colunas.`);
  ids.forEach(coluna);
  for (const s of somas) if (coluna(s).tipo !== 'numero') throw invalido('Só dá para somar colunas de número.');

  const valores = [];
  const parametro = (v) => { valores.push(v); return `$${valores.length}`; };
  const onde = [];
  const { de, ate } = corpo;
  if (a.exigePeriodo && !(de && ate)) throw invalido('Informe a data de início e a de término.');
  for (const d of [de, ate]) if (d && !ehDia(d)) throw invalido('Data inválida.');
  if (de && ate && de > ate) throw invalido('A data de término é antes da de início.');
  if (de || ate) {
    const c = coluna(corpo.periodo ?? a.periodo);
    if (!['quando', 'dia'].includes(c.tipo)) throw invalido('O período precisa de uma coluna de data.');
    const inicio = c.tipo === 'quando' ? (p) => `(${p}::date::timestamp ${FUSO})` : (p) => `${p}::date`;
    const depois = c.tipo === 'quando' ? (p) => `((${p}::date + 1)::timestamp ${FUSO})` : (p) => `(${p}::date + 1)`;
    if (de) onde.push(`${c.sql} >= ${inicio(parametro(de))}`);
    if (ate) onde.push(`${c.sql} < ${depois(parametro(ate))}`);
  }
  if (lista(corpo.filtros).length > MAX_FILTROS) throw invalido(`Use até ${MAX_FILTROS} filtros.`);
  for (const f of lista(corpo.filtros)) {
    const c = coluna(f?.coluna);
    const regras = { ...COMPARA[c.tipo], ...VAZIO };
    if (!Object.hasOwn(regras, f.regra ?? '')) throw invalido(`Escolha como comparar no filtro ${c.nome}.`);
    onde.push(regras[f.regra](c.sql, (tipo) => parametro(valorDe(tipo, f.valor, c.nome))));
  }
  const base = `FROM ${a.de}${onde.length ? ` WHERE ${onde.join(' AND ')}` : ''}`;

  // No resumo, data e hora viram dia ou mês: agrupar por segundo não junta nada.
  const formato = corpo.datasPor === 'mes' ? 'YYYY-MM' : 'YYYY-MM-DD';
  const saida = (c) => {
    if (c.tipo === 'dia') return `to_char(${c.sql}, '${corpo.resumo ? formato : 'YYYY-MM-DD'}')`;
    return c.tipo === 'quando' && corpo.resumo ? `to_char(${c.sql} ${FUSO}, '${formato}')` : c.sql;
  };
  const campos = [...ids.map((id) => saida(a.colunas[id])), ...(corpo.resumo ? ['COUNT(*)::float8', ...somas.map((s) => `COALESCE(SUM(${a.colunas[s].sql}), 0)`)] : [])];
  const cabecas = [...ids, ...(corpo.resumo ? [TOTAL, ...somas.map((s) => `soma:${s}`)] : [])];
  const pedida = cabecas.indexOf(corpo.ordem?.coluna);
  // Sem escolha: a lista vem da data mais recente; o resumo, do maior para o menor.
  const sentido = corpo.ordem?.desce ? 'DESC' : 'ASC';
  const ordem = pedida >= 0 ? `${pedida + 1} ${sentido} NULLS LAST` : corpo.resumo ? `${ids.length + 1} DESC` : `${a.colunas[a.periodo].sql} DESC NULLS LAST`;
  const pagina = Number.isInteger(corpo.pagina) && corpo.pagina > 0 && corpo.pagina < 1000 ? corpo.pagina : 0;
  const nomeados = campos.map((c, i) => `${c} AS c${i}`).join(', ');
  const sql = corpo.resumo
    ? `SELECT ${nomeados} ${base} GROUP BY ${ids.map((_, i) => i + 1).join(', ')} ORDER BY ${ordem}, ${ids.map((_, i) => i + 1).join(', ')} LIMIT ${MAX_GRUPOS + 1}`
    : `SELECT ${nomeados} ${base} ORDER BY ${ordem}, ${a.chave} LIMIT ${POR_PAGINA + 1} OFFSET ${pagina * POR_PAGINA}`;
  const totais = `SELECT COUNT(*)::float8 AS registros${somas.map((s, i) => `, COALESCE(SUM(${a.colunas[s].sql}), 0) AS s${i}`).join('')} ${base}`;
  return { sql, totais, valores, colunas: cabecas, limite: corpo.resumo ? MAX_GRUPOS : POR_PAGINA, somas };
}

export async function gerarRelatorio(corpo) {
  const { sql, totais, valores, colunas, limite, somas } = montar(corpo);
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query(`SET LOCAL statement_timeout = '${TEMPO_MAXIMO}'`);
    const { rows } = await client.query({ text: sql, values: valores, rowMode: 'array' });
    const { rows: [t] } = await client.query(totais, valores);
    await client.query('COMMIT');
    return { colunas, linhas: rows.slice(0, limite), temMais: rows.length > limite, registros: t.registros, somas: somas.map((_, i) => t[`s${i}`]) };
  } catch (erro) {
    await client.query('ROLLBACK').catch(() => {});
    if (erro.code === '57014') throw new DomainError({ status: 422, code: 'RELATORIO_PESADO', title: 'Este relatório tem dados demais. Escolha um período menor ou use mais filtros.' });
    throw erro;
  } finally { client.release(); }
}
