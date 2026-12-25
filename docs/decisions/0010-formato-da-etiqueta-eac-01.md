# 0010: formato da etiqueta (modelo EAC-01)

**Status:** aceita (dezembro de 2026)

## Decisão

A etiqueta de carga segue o **modelo EAC-01**, com **código de barras Code 128** e **QR Code**.

## Pendente

- O formato do endereço de prateleira e a impressora usada (spec, seção 16, item 10) continuam em aberto.

## Implementado (dez/2026)

- A etiqueta impressa (10 x 6 cm) traz o mesmo código em **Code 128** e em **QR Code**. Antes saía em Code 39, sem QR.
- A câmera do coletor lê Code 128, QR Code e também **Code 39**, por causa das etiquetas já impressas e coladas nas cargas.
- O coletor não é Zebra (ADR 0011).
