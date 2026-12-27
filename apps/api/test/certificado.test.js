// A conexão com o banco em nuvem só vale com um servidor de certificado reconhecido.
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { CERTIFICADOS_SUPABASE, conexaoDaNuvem } from '../../../infra/db/certificado.mjs';

const BASE = 'postgres://u:s%40nha@banco.exemplo.com:6543/postgres';

test('os certificados do Supabase são os oficiais e estão na validade', () => {
  const digitais = CERTIFICADOS_SUPABASE.map((pem) => {
    const c = new X509Certificate(pem);
    assert.ok(c.ca && new Date(c.validTo) > new Date());
    return c.fingerprint256.slice(0, 11);
  });
  assert.deepEqual(digitais, ['80:70:25:AD', '5F:9B:77:95']);
});

test('o endereço não consegue desligar a conferência do certificado', () => {
  for (const extra of ['', '?sslmode=no-verify', '?sslmode=require', '?ssl=0', '?SSLMODE=disable', '?sslmode=disable&uselibpqcompat=true']) {
    const { ssl, connectionParameters } = new pg.Client(conexaoDaNuvem(BASE + extra));
    assert.equal(ssl.rejectUnauthorized, true, extra);
    assert.equal(connectionParameters.password, 's@nha');
  }
});

test('as outras opções do endereço continuam valendo', () => {
  assert.equal(conexaoDaNuvem(`${BASE}?sslmode=require&application_name=luro`).connectionString, `${BASE}?application_name=luro`);
});
