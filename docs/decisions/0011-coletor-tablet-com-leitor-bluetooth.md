# 0011: coletor é tablet com leitor de código de barras Bluetooth

**Status:** aceita (dezembro de 2026)

## Decisão

O coletor não é uma Zebra. A operação usa **tablet comum com leitor de código de barras Bluetooth** à parte. O sistema roda no navegador do tablet.

## Requisito (dez/2026)

O coletor precisa funcionar em todos os modelos de tablet, versões de Android e tipos de leitor. Na prática:

- **Leitor em modo teclado (HID):** funciona em qualquer navegador. É o caminho principal.
- **Leitor em modo serial (SPP):** o navegador não lê. Precisa ser configurado para modo teclado, ou exige app Android nativo.
- **Câmera do tablet:** alternativa para qualquer aparelho, com decodificador em JavaScript. Exige HTTPS e permissão de câmera.
- **Android:** funciona em qualquer versão com navegador atualizado. Versões antigas precisam de um mínimo definido.

"Todos" só pode ser garantido dentro desse recorte.

**Definido (dez/2026):**
- Android mínimo: **8.0**.
- Leitor em modo serial (SPP): **configurar para modo teclado**. Sem app Android nativo por enquanto.

## Consequências

- Não há DataWedge nem API de coletor Zebra. A captura do código vem do leitor como entrada de teclado ou de porta serial, dependendo do modo do leitor, e não de uma API da Zebra.
- O campo de bipagem precisa estar sempre com foco. O leitor envia o código seguido de Enter.
- A leitura pela câmera do tablet fica como alternativa, com decodificador próprio (ZXing), sem depender do BarcodeDetector do navegador.
- A fila offline (PWA) continua pendente: é a maior lacuna para o pátio com rede ruim, e vale para qualquer tablet.

## Pendente

- Os equipamentos por empilhadeira (spec, seção 16, item 15) continuam em aberto.

**Implementado (dez/2026):**
- Campo de bipagem recupera o foco em todas as telas do coletor e da desova (`useLeitor`), inclusive Lacre, Conferência e lista de contêineres.
- Leitura pela câmera em todas as telas com campo de bipagem (botão "Ler com a câmera"). Decodificador ZXing para Code 128, QR Code e Code 39 (etiquetas antigas), carregado só quando a câmera é aberta. Exige HTTPS.
- Testado no Chrome com câmera virtual, nos três formatos: a leitura entrega o código ao campo e envia.
- Testes em aparelhos Android aprovados pelo responsável do projeto em 25/12/2026, antes da mudança da etiqueta para Code 128 e QR Code.
