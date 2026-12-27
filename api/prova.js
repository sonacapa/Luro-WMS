// TEMPORÁRIO: só confere o certificado do pooler. Não usa senha nem lê dados.
import net from 'node:net'; import tls from 'node:tls'; import dns from 'node:dns/promises';
import { conexaoDaNuvem } from '../infra/db/certificado.mjs';
const { ssl } = conexaoDaNuvem('postgres://x@y/z');
const provar = (host, port, ca, servername = host) => new Promise((ok) => {
  const s = net.connect({ host, port }); const fim = (r) => { s.destroy(); ok({ host, port, ...r }); };
  s.setTimeout(6000, () => fim({ erro: 'tempo' })); s.on('error', (e) => fim({ erro: e.code }));
  s.on('connect', () => s.write(Buffer.from([0, 0, 0, 8, 4, 210, 22, 47])));
  s.once('data', (d) => { if (d.toString()[0] !== 'S') return fim({ erro: 'sem ssl' });
    const t = tls.connect({ socket: s, servername, ca, rejectUnauthorized: true }, () => { const c = t.getPeerCertificate(); fim({ autorizado: t.authorized, nome: c.subject?.CN, emissor: c.issuer?.CN, vence: c.valid_to }); });
    t.on('error', (e) => fim({ erro: e.code, msg: e.message })); });
});
export default async function (req, res) {
  const r = [];
  for (const h of ['aws-0-sa-east-1.pooler.supabase.com', 'aws-1-sa-east-1.pooler.supabase.com']) for (const p of [5432, 6543]) r.push(await provar(h, p, ssl.ca));
  r.push({ teste: 'sem o certificado novo', ...(await provar('aws-1-sa-east-1.pooler.supabase.com', 6543, undefined)) });
  r.push({ teste: 'nome errado', ...(await provar('aws-1-sa-east-1.pooler.supabase.com', 6543, ssl.ca, 'outro.exemplo.com')) });
  r.push(await provar('db.btwamortcezrsgdygpls.supabase.co', 5432, ssl.ca));
  res.json(r);
}
