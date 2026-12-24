# 0003: Lote gerado pelo sistema, um por BL, e desconsolidação

**Status:** aceita (dezembro de 2026)

**Contexto:** a carga chega manifestada num BL master e pode ser desconsolidada, antes ou depois de armazenada. Cada BL house resultante é outro BL e outro lote. A Portaria Coana 72/2022, art. 11, exige código sequencial irrepetível para o lote e número próprio para os lotes obtidos por desconsolidação. A Receita não define formato (FAQ Recintos).

**Decisão:**

- O lote tem 7 dígitos, em sequência única a partir de `1000001`, que não reinicia no ano. Ninguém digita, e o banco recusa o mesmo lote em dois BLs. O número de um lote que saiu de uso não volta.
- 1 BL = 1 lote. Carga sem desconsolidação tem um lote só, no próprio BL master.
- Um lote tem quantas etiquetas forem precisas. Todas levam o mesmo lote; cada uma tem o seu código (L + 9 dígitos) e a sua quantidade.
- A quantidade amarrada à etiqueta é definida na coleta (padrão 1). Etiqueta registrada já pode ser endereçada, sem esperar o fechamento da desova.
- A nacionalização não troca o lote: muda a situação da mercadoria e a declaração vinculada.

**Desconsolidação (só coordenação):**

- O BL original sai de uso, sem apagar, e cada BL house ganha um lote. A soma dos volumes tem de ser igual à do BL original.
- Etiqueta sem volume registrado é cancelada. Etiqueta com carga continua válida até ser trocada em Coletor > Trocar etiqueta.
- Na troca, a etiqueta nova nasce com outro código, na mesma posição, e leva travas e avarias. A antiga é cancelada.
- Etiqueta com volumes de dois BLs é dividida: a parte separada sai sem posição e segue para o endereçamento. Etiqueta travada não é dividida.
- Enquanto houver troca pendente, a desova não fecha, o lote antigo não pode ser agendado e os BLs house não podem ser desconsolidados de novo.
- Falta e sobra do BL original são apuradas de novo em cada BL house.
- Carga em agendamento, em carregamento ou expedida não pode ser desconsolidada.

**Em aberto:** entreposto aduaneiro. A Portaria trata como inconsistência a admissão no regime antes da desconsolidação. O sistema ainda não registra a admissão, então só avisa a coordenação.
