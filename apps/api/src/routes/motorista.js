// Rotas do motorista. Separadas das da equipe: outra chave de acesso e só o agendamento do próprio celular.
import { Router } from 'express';
import { entrar, exigirMotorista, sair } from '../motorista/acesso.js';
import { agendamentosDoMotorista, estouIndo, fotoDoTermo, termoDoMotorista } from '../motorista/service.js';
import { dadosDoTerminal } from '../terminal/service.js';

const codigo = (req) => String(req.params.codigo ?? '').trim().toUpperCase().slice(0, 30);
// Na Vercel o endereço de quem chama vem no cabeçalho que ela mesma escreve. Fora dela, vale o da conexão.
const origem = (req) => (process.env.VERCEL ? req.get('x-real-ip') : null) ?? req.socket.remoteAddress;

export function motoristaRouter() {
  const r = Router();
  r.use('/motorista', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  // Só o nome, para o topo da tela de entrada.
  r.get('/motorista/terminal', async (req, res) => res.json({ nome: (await dadosDoTerminal())?.nome ?? null }));
  r.post('/motorista/entrar', async (req, res) => res.json(await entrar(req.body ?? {}, origem(req))));
  r.post('/motorista/sair', exigirMotorista, async (req, res) => { await sair(req.motorista.tokenHash); res.status(204).end(); });
  r.get('/motorista/agendamentos', exigirMotorista, async (req, res) => res.json(await agendamentosDoMotorista(req.motorista.celular)));
  r.post('/motorista/agendamentos/:codigo/estou-indo', exigirMotorista, async (req, res) => res.json(await estouIndo(req.motorista.celular, codigo(req))));
  r.get('/motorista/agendamentos/:codigo/termo', exigirMotorista, async (req, res) => res.json(await termoDoMotorista(req.motorista.celular, codigo(req))));
  r.get('/motorista/agendamentos/:codigo/fotos/{*foto}', exigirMotorista, async (req, res) => {
    const imagem = await fotoDoTermo(req.motorista.celular, codigo(req), `/${[].concat(req.params.foto).join('/')}`);
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).type('image/jpeg').send(imagem);
  });
  return r;
}
