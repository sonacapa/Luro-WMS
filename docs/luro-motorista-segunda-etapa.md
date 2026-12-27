# LuRo Motorista: plano da segunda etapa

Plano registrado em 27/12/2026. Ainda não construído.

## Resumo

O LuRo Motorista é uma página de celular em que o motorista acompanha só o agendamento dele e é avisado quando pode ir para a doca. O link é um só, igual para todos: ele digita a placa e o celular, sem criar conta nem senha.

A recomendação é construir assim:

- **Um sistema separado na tela, ligado ao mesmo banco.** O motorista tem endereço próprio e nunca entra no LuRo WMS. O que a equipe registra no LuRo aparece para ele na hora.
- **Aviso gratuito no celular primeiro, WhatsApp automático depois.** O aviso do navegador não tem custo por mensagem. O WhatsApp oficial entra como opção paga.
- **A equipe vê se o aviso chegou.** Se o motorista não responder, a tela mostra o telefone para ligar.

O LuRo já guarda quase tudo que o motorista precisa ver. Faltam o nome e o celular dele, a página de entrada e o envio dos avisos.

## Como funciona para o motorista

O motorista entra com a placa e o celular informados no agendamento. A partir daí, cada passo da equipe no LuRo muda a tela dele.


A tela do motorista muda junto com o LuRo (dados de exemplo)\
ABC1D23 · 1. Pendente para carregar · Hoje, 14:00 · No horário · Volumes · 120 · Avaria · 2 volumes · Doca · Na liberação · Como chegar\
ABC1D23 · 2. Liberado · Vá para a Doca 3 · Liberado às 14:20 · Volumes · 120 · Avaria · 2 volumes · Espera · 35 min · Estou indo\
ABC1D23 · 3. Concluído · 120 de 120 · volumes carregados · Espera · 35 min · Carregamento · 1 h 10 min · Avaria · 2 volumes · Ver resumo

| O que a equipe faz no LuRo | O que o motorista vê | Aviso no celular |
| --- | --- | --- |
| Cria o agendamento | “Pendente para carregar”, com dia, hora, placa, volumes e endereço do terminal | Novo agendamento, se ele já usa o aplicativo |
| Muda a data ou a hora | Novo horário, com o antigo riscado | Horário mudou |
| Registra a chegada | “Você está no terminal. Aguarde ser chamado.” e o tempo de espera | Não precisa |
| Libera com doca | “Liberado. Vá para a Doca 3.” | Toca e vibra, com botão “Estou indo” |
| Libera sem doca | “Liberado. Siga a orientação da equipe.” | Toca e vibra, com botão “Estou indo” |
| Troca a doca | “A doca mudou para a Doca 5.” | Toca e vibra |
| Inicia o carregamento | Quantos volumes já foram carregados | Não precisa |
| Registra avaria na carga | Quantos volumes têm avaria e o aviso de que há termo para assinar | Carga com avaria |
| Fecha o carregamento | Resumo final, com volumes e tempos | Carregamento concluído |
| Retém ou cancela | “Procure a equipe do terminal.” | Atenção no carregamento |

Quando a equipe desfaz uma etapa no LuRo, a tela do motorista também volta. Se ele já tinha sido chamado, recebe um aviso para aguardar.

### Como o motorista fica ligado ao agendamento, sem conta

A placa e o celular informados pela transportadora no agendamento fazem o papel da conta. O link é um só, igual para todos os motoristas.

1. A transportadora faz o agendamento e informa a placa do veículo e o celular do motorista.
2. O motorista abre o link único, que pode ficar num cartaz na portaria e com as transportadoras.
3. Ele digita a placa e o celular. Se os dois baterem com um agendamento ativo, a página abre.
4. O primeiro aparelho que entrar fica ligado ao agendamento e recebe os avisos.
5. Na próxima viagem com o mesmo celular, o agendamento novo aparece sozinho.

**O acesso vale assim que o agendamento é feito.** O motorista não precisa esperar chegar ao terminal: entra com a placa e o celular e vê o agendamento como pendente para carregar.

**Se os dados não baterem**, a página pede para conferir com a transportadora. A equipe também consegue corrigir a placa e o celular no LuRo.

| Situação | O que acontece |
| --- | --- |
| Trocou o caminhão | A placa é alterada no agendamento. O motorista continua ligado e vê a placa nova |
| Trocou o motorista | O celular é alterado no agendamento. O aparelho antigo perde o acesso e o novo motorista entra com os dados dele |
| Trocou de aparelho | A equipe autoriza o aparelho novo, e o antigo deixa de receber avisos |
| Mesma placa com dois agendamentos | O motorista vê os dois, se o celular for o mesmo nos dois |
| Outra pessoa tenta entrar | Sem a placa e o celular certos não abre. Depois de 5 erros, a entrada trava por 15 minutos |

A placa sozinha não basta, porque qualquer pessoa lê a placa no caminhão. Por isso o celular é obrigatório no agendamento.

## O que o motorista vê e o que não vê

Ele vê só o que precisa para carregar e ir embora: horário, doca, volumes, avaria e tempos.

**Atraso com o motivo certo.** Hoje o LuRo marca atraso quando a hora passou e o carregamento não começou, sem dizer de quem. Para o motorista, são dois casos:

- **Motorista atrasado:** a hora passou e a chegada não foi registrada.
- **Terminal atrasado:** ele já chegou, a hora passou e ainda não foi liberado.

**Tempos mostrados.** Os três saem de horários que o LuRo já grava:

- **Espera:** da chegada até a liberação.
- **Carregamento:** do início até o fim.
- **Total no terminal:** da chegada até o fim do carregamento. A saída pela portaria ainda não é registrada.

**O que fica de fora.** Cliente dono da carga, número do BL, situação na aduana, posição no armazém, outros veículos e nome de quem operou. Se outra pessoa conseguir entrar, nada disso aparece.

## O que o LuRo já tem e o que falta

A maior parte dos dados já existe no banco. O trabalho novo está no acesso do motorista e nos avisos.

| Informação | Situação | O que falta fazer |
| --- | --- | --- |
| Data, hora, placa, transportadora e veículo | Já existe | Nada |
| Quantidade de volumes e quanto já foi carregado | Já existe | Nada |
| Doca, ou liberação sem doca | Já existe | Nada |
| Chegada, liberação, início e fim | Já existe | Nada |
| Avaria e termo de avaria | Já existe | Versão curta para o celular |
| Atraso | Existe em parte | Separar motorista atrasado de terminal atrasado |
| Nome e celular do motorista | Não existe | Campos novos no agendamento |
| Página de entrada, com placa e celular | Não existe | Conferir os dados e ligar o aparelho ao agendamento |
| Avisos enviados, recebidos e respondidos | Não existe | Tabela nova e tela para a equipe |
| Resposta “Estou indo” | Não existe | Botão no aviso e sinal na agenda |
| Endereço do terminal e como chegar | Existe em parte | Botão que abre o mapa |

No LuRo WMS entram três mudanças pequenas: os campos do motorista no agendamento, o botão para autorizar um aparelho novo e um sinal na agenda mostrando se ele entrou, recebeu e respondeu.

## Sistemas parecidos

O projeto mais próximo da ideia é o Pátio Push: chama o motorista para a doca, sem custo por mensagem, e avisa a equipe quando a chamada não chega.

**No mercado**

| Sistema | O que faz para o motorista | Ideia para o LuRo |
| --- | --- | --- |
| [Caminho Ágil, da Santos Brasil](https://sopesp.com.br/2021/09/02/santos-brasil-cria-app-para-caminhoneiros) | Mostra agendamentos, rota e se ele está adiantado, no horário ou atrasado. Aceita aviso de chegada a menos de 1 km | Situação do horário em destaque |
| [Smart Gate, da DP World](https://apps.apple.com/br/app/smart-gate-santos/id6753637837) | Avisa cada etapa, do agendamento à saída. Nota 1,9 na loja da Apple, com queixas de cadastro e de abrir o aplicativo | Avisar cada etapa, mas sem cadastro nem senha |
| [TCP GO, de Paranaguá](https://mundologistica.com.br/noticias/terminal-de-conteineres-de-paranagua-bate-recorde) | QR Code no lugar da guia impressa, aviso de mudança de data e situação do terminal | QR Code para a portaria, numa fase seguinte |
| [SMS do Porto de Paranaguá](https://mundologistica.com.br/noticias/motoristas-recebem-liberacao-de-descarga-por-sms-em-paranagua) | Mensagem quando o terminal libera, e o operador vê se chegou. Sem celular cadastrado, não funciona | Celular obrigatório no agendamento |
| [Ahamove](https://developers.ahamove.com/en/onwheel/dock/dang-tai-quan-ly-lich-hen-dock) | Aviso ao criar o agendamento e ao chegar, com número na fila | Mostrar a posição na fila |
| [Trizy](https://www.trizy.com.br/) | Agendamento com QR Code para pátio e doca e comprovante digital | Comprovante no final |

**No GitHub**

| Projeto | O que tem de útil | Limite |
| --- | --- | --- |
| [Pátio Push](https://github.com/Robmar10/patio-push) | Aviso que se repete até o motorista tocar em “Estou indo”, confirmação de que chegou no celular e alerta para a equipe ligar após 75 segundos | Entrada única por PIN, sem usuários |
| [Docka](https://github.com/raftecgit/docka) | Página do motorista com “Estou a caminho”, “Cheguei”, QR Code e avisos. Guarda a distância, não a localização | Entra por CPF e código de SMS, que tem custo |
| [AgendaDoca](https://github.com/Oseas-Basto/agendadoca) | Fila de avisos e WhatsApp opcional por cliente, com a mesma base técnica do LuRo (Supabase e Vercel) | Sem tela própria para o motorista |
| [Estudo de caso de aplicativo portuário](https://github.com/laismoreira07/driver-app-port-logistics-case-study) | Jornada completa, regras e lista de testes | É só documentação, sem código |

Não encontrei licença de uso no Pátio Push, no Docka nem no AgendaDoca. Servem como referência de ideia; o código não deve ser copiado para um sistema que será vendido.

## Avisos no celular

O aviso gratuito do navegador é a base, e a tela da equipe mostra quando ele não funcionou.

| Canal | Custo por mensagem | Vantagem | Limite |
| --- | --- | --- | --- |
| Aviso do navegador | Sem custo | Toca com o celular bloqueado | No iPhone, só funciona se ele colocar a página na [tela de início](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) (iOS 16.4 ou mais novo) |
| WhatsApp enviado pela equipe | Sem custo | Funciona em qualquer celular | A equipe toca em enviar a cada vez |
| WhatsApp automático, pela API oficial | [R$ 0,035](https://www.socialhub.pro/blog/preco-whatsapp-api-2026-brasil/) | Chega sem instalar nada | Exige conta aprovada; a plataforma pode cobrar à parte |
| Ligação da equipe | Tarifa comum | Resolve quando o resto falha | Depende de alguém ligar |

Com 1.000 carregamentos no mês e 4 avisos em cada um, o WhatsApp automático custaria cerca de R$ 140 por mês, sem contar a plataforma.

Sem internet no celular, nenhum aviso chega. Por isso a agenda mostra três sinais para a equipe: **enviado**, **chegou no celular** e **respondeu**. Se não houver resposta em pouco mais de um minuto, aparece o botão de ligar.

### Opção: link para baixar o aplicativo

Se o link levar o motorista a baixar o aplicativo, o próprio aplicativo envia a notificação para o aparelho, sem custo por mensagem e sem depender do WhatsApp. O motorista só precisa permitir as notificações na primeira vez.

Há dois jeitos de fazer:

- **Instalar a própria página como aplicativo.** O link abre a página e um botão “Instalar” coloca o ícone no celular. Não passa por loja, atualiza sozinho e aproveita tudo o que já está neste plano.
- **Aplicativo completo para baixar.** No Android, dá para baixar direto pelo link, mas o Google passou a cobrar [identificação de quem publica](https://bitcritiq.com/android-sideloading-developer-verification/), e a regra ainda está mudando. No iPhone, o caminho é a loja de aplicativos.

Sugestão: começar pela página instalada e passar para o aplicativo completo se os avisos falharem nos testes com celulares de verdade. O link sem instalar continua valendo para quem não quiser baixar nada.

## Segurança, dados pessoais e a lei das 5 horas

O motorista só consulta o agendamento dele e responde “Estou indo”. Ele não altera nada da operação.

- **Entrada:** link único, com placa e celular. O acesso termina 24 horas depois do fim do carregamento, ou na hora se o agendamento for cancelado.
- **Separação:** o endereço do motorista tem consultas próprias e limite de tentativas. Não usa o login do LuRo WMS.
- **Dados pessoais:** guardar só nome e celular, com prazo para apagar. Não pedir CPF, CNH, foto nem localização na primeira versão. O jurídico precisa validar o prazo e o texto de privacidade.
- **Nome do terminal:** vem do cadastro “Dados do terminal”, sem empresa fixa no código.

**A hora da chegada tem valor legal.** A [Lei 11.442, art. 11](https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/lei/l11442.htm) dá 5 horas para carga e descarga, contadas da chegada. Depois disso, o transportador tem direito a um valor por tonelada e por hora, hoje de [R$ 2,50](https://filazero.net/blog/como-calcular-estadia-de-caminhao/). Embarcador e destinatário também devem informar a hora de chegada, sob risco de multa de até 5% do valor da carga.

Mostrar o tempo de espera ao motorista dá transparência, mas também vira prova. O comprador do sistema deve poder escolher se esse tempo aparece, e o jurídico deve dizer como a regra se aplica a um terminal alfandegado.

## Ordem de construção

Cada fase já serve sozinha e só vai para produção depois de testada e aprovada.

1. **Acompanhar.** Nome e celular no agendamento, link único com entrada por placa e celular, cartaz com QR Code e a página com horário, doca, volumes, avaria, atraso e tempos.
2. **Avisar.** Aviso no celular quando liberar, trocar a doca, mudar o horário, houver avaria e concluir. Botão “Estou indo” e sinais na agenda da equipe.
3. **Comprovar.** Resumo final em PDF e termo de avaria no celular, com confirmação de recebimento.
4. **Automatizar.** WhatsApp oficial, QR Code para a portaria, posição na fila e aviso de chegada pelo próprio motorista.

A fase 2 precisa de teste com celulares de verdade: Samsung, Motorola ou Xiaomi e iPhone, com a tela bloqueada e sem internet.

## Decisões em aberto

Já decidido: um link só para todos, e a transportadora informa a placa e o celular. A fase 1 depende das três primeiras.

- [ ] A transportadora faz o agendamento numa tela própria, ou passa os dados e a equipe cadastra no LuRo? Hoje só a equipe cadastra.
- [ ] Depois de quantos minutos conta como atraso? Hoje o LuRo não dá tolerância.
- [ ] O tempo de espera aparece para o motorista em todos os terminais ou é opcional? Sugestão: opcional.
- [ ] O motorista vê o termo de avaria inteiro ou só a quantidade avariada? Sugestão: só a quantidade na fase 1, porque o termo mostra dados do cliente.
- [ ] O sistema atende só o carregamento ou também quem traz contêiner para desova? Sugestão: começar pelo carregamento.
- [ ] O WhatsApp automático entra no preço de venda ou é cobrado à parte?

* [ ] O motorista instala a página como aplicativo ou baixa um aplicativo completo? Sugestão: começar pela página instalada.
