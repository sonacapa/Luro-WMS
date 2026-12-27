// CNPJ com pontos, barra e traço. Incompleto fica como a pessoa digitou.
export function formatarCnpj(valor) {
  const c = String(valor ?? '').toUpperCase().replace(/[.\-/\s]/g, '');
  return c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : String(valor ?? '');
}
