// Layout do armazém na API (spec, seção 8.1).
import { request } from './client.js';

export function fetchLayout(token) {
  return request('/layout/zones', { token });
}

export function createStreet(token, street) {
  return request('/layout/streets', { method: 'POST', token, body: street });
}

export function createRack(token, rack) {
  return request('/layout/racks', { method: 'POST', token, body: rack });
}

export function publishLayout(token) {
  return request('/layout/publish', { method: 'POST', token, body: {} });
}
