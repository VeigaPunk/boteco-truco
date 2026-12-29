# Boteco Truco

Truco Paulista numa mesa de boteco, para Android. Joga-se sozinho contra o computador ou em sala com os amigos, em duplas ou mano a mano, em português ou inglês. Irmão do Bluff Harbour e do Boteco Presidente: mesma estrutura, outro jogo.

**[Instalar com um toque](https://github.com/VeigaPunk/boteco-truco/raw/downloads/boteco-truco.apk)** (Android 8 ou mais novo). Toque no link pelo celular, abra o arquivo baixado e permita instalar desta fonte. Todas as versões ficam em [Releases](https://github.com/VeigaPunk/boteco-truco/releases/latest).

*São Paulo truco, the Brazilian bar-table card game, for Android: solo against the computer or in a room with friends, in pairs or one on one, in Portuguese and English. Tap the link above on your phone to install.*

![Boteco Truco](docs/showcase/card.png)

## iPhone e iPad

O mesmo jogo, na mesma mesa online, em `ios/` (iOS 16 ou mais novo). Não está na App Store: o arquivo `.ipa` se instala com SideStore, AltStore ou Sideloadly, que o assinam com o seu Apple ID. Com um Apple ID gratuito a assinatura vale 7 dias e o SideStore e o AltStore a renovam.

O GitHub Actions (`.github/workflows/ios.yml`) compila num Mac, confere o `.ipa` e joga uma mão inteira no simulador de iPhone; o arquivo sai no artefato `boteco-truco-ipa`. Ainda não foi testado num iPhone de verdade. A música é Ogg Vorbis: iPhones com iOS antigo, sem suporte a esse formato, ficam só com os efeitos. Em segundo plano o iOS mantém uma mesa online por cerca de 30 segundos.

## Regras

- Baralho de 40 cartas (sem 8, 9 e 10), três para cada um. Em duplas, seu parceiro senta na sua frente.
- Ordem, da mais fraca à mais forte: 4 5 6 7 Q J K A 2 3.
- A **vira** é a carta aberta ao lado do monte. As quatro cartas do valor seguinte são as **manilhas** e ganham de tudo, na ordem ouros, espadas, copas, paus (o zap).
- Cada mão tem até três rodadas e vale 1 ponto. Leva a mão quem ganhar duas. Se a primeira empatar, a segunda decide; se outra empatar, vale quem ganhou a primeira.
- Na sua vez você pode gritar **TRUCO** (vale 3). O outro lado aceita, corre ou aumenta: **SEIS**, **NOVE**, **DOZE**. Quem pediu por último não aumenta de novo.
- **Mão de onze**: a dupla que chega a 11 olha as cartas uma da outra e decide se joga. Se jogar, a mão vale 3; se correr, o outro lado ganha 1.
- **Mão de ferro**: 11 a 11. Todo mundo joga no escuro e quem levar a mão ganha a partida.
- Da segunda rodada em diante dá para jogar uma carta encoberta, que não vale nada (regra da casa, ligada em "Montar a mesa").
- A partida vai a 12. O garçom sempre tem um conselho, e há três níveis de mesa: Amistoso, Boteco e Valendo a conta.

## Sala com amigos

Um celular abre a sala e manda o código de seis letras (ou o convite pronto). Os outros entram com o código, cada um escolhe a dupla, e lugar vazio fica com o computador. O celular do anfitrião comanda a mesa; ninguém recebe as cartas dos outros. Todos precisam do aplicativo e de internet.

## Código

| Onde | O quê |
| --- | --- |
| `logic.js` | Regras, computador e conselho do garçom. Puro e determinístico, sem DOM. |
| `client.js` | Telas, entrada e sessões (sozinho, anfitrião, convidado). |
| `src/table.js`, `src/render.js`, `src/cards.js` | Cartas na mesa, cenário em canvas, desenho do baralho. |
| `src/room.js`, `src/net.js` | Salas: o anfitrião comanda; o PeerJS só apresenta os aparelhos. |
| `src/i18n.js` | Todos os textos, PT e EN. |
| `src/links.js` | O link de afiliado, num lugar só. |
| `android/` | O aplicativo: uma WebView com os arquivos deste repositório. |
| `ios/` | O aplicativo para iPhone e iPad: uma WKWebView com os mesmos arquivos. |
| `docs/showcase/` | Cartão, vídeos e textos de divulgação. |

```sh
node tests/rules.mjs && node tests/room.mjs   # testes
python3 -m http.server                        # jogar no navegador
python3 tools/make-music.py                   # refazer a trilha (numpy, ffmpeg)
tools/build-apk.sh                            # APK assinado (JDK 17+, Android SDK 36)
```

O APK leva só arquivos versionados no git. A chave de assinatura fica fora do repositório, em `~/.config/boteco-truco/`. Sem ela não dá para atualizar um aplicativo já instalado.

As fontes são SIL OFL 1.1 (`assets-src/fonts/`) e o PeerJS é MIT (`vendor/peerjs/LICENSE`). A trilha é sintetizada por `tools/make-music.py`.

## Apoie o projeto

O jogo é gratuito e não tem anúncios. Se você cria imagens, vídeos ou layouts, [assine o Open Design por este link](https://go.open-design.ai/?utm_source=affiliate&utm_medium=creator&utm_campaign=affiliate_evergreen&utm_content=aff_043&ref=88c238593f8e430784a0777a6ea27868) (link de afiliado: o autor ganha comissão). O mesmo link aparece na tela inicial do aplicativo.
