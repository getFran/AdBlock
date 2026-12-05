---
name: twitch-la-grabacion-del-directo-como-fuente
description: 2026-12-05 — la salida al midroll que llega a todos los tokens es el VOD que Twitch graba del propio directo (stream.archiveVideo, RECORDING, index-dvr.m3u8 en CloudFront): mismo medio y mismas marcas de tiempo que el directo, en trozos de 10 s, 10-20 s por detrás y sin pasar por el cosido de anuncios. Cómo se entra (discontinuidad + fechado como continuación, se repiten ~10 s), cómo se vuelve (por el reloj del stream), qué hace el player con cada cosa, en qué canales no hay (sin archivo, VOD de suscriptores) y lo que se descartó ese día.
metadata:
  type: project
---

**De dónde sale.** Fran, 2026-12-05, tras decirle que nadie tenía arreglo para el pod congelado
([[twitch-el-midroll-llega-a-todos-los-tokens]]): *"mientras los otros buscan una solucion, haz tu lo mismo en paralelo
a ver si consigues encontrar tu algo"*. Y antes, a la propuesta de un aviso encima del player: *"no quiero el aviso
durante el corte"*.

**La fuente.** Mientras un canal guarda sus emisiones, el directo se escribe a la vez como VOD:
`user.stream.archiveVideo { id status }` (status `RECORDING`), token con el mismo `PlaybackAccessToken` persistido
(`isVod: true`), master en `usher.ttvnw.net/vod/<id>.m3u8` con los **mismos nombres de calidad** que el directo, y cada
variante es una playlist `EVENT` pública en CloudFront (`…/<calidad>/index-dvr.m3u8`, sin token en la URL) que crece
un segmento de 10 s cada 10 s. Medido ese día:

- **No pasa por el cosido de anuncios.** En los midrolls de reventxz de las 13:34Z y 13:48Z siguió listando contenido
  mientras todas las sesiones del directo listaban 64 s y 128 s de anuncio.
- **Es el mismo medio.** `1650.ts` llevaba PTS 16562,033 a 16571,999 y el segmento del directo de las 13:34:51 era PTS
  16570,033 a 16571,999: su último quinto, mismos PID. En fMP4 (teshrak) igual con `tfdt`. Segmento *k* del VOD =
  números 5k..5k+4 de `LIVE-SEQUENCE` **solo donde todos los segmentos del directo miden lo mismo**; en caedrel
  (segmentos irregulares) y en ibai (4,17 s en directo, 12,5 s en el VOD) la cuenta por número falla por 17 y 6
  segmentos y lo único exacto es el reloj del stream (el PTS del primer PES de vídeo, o el `tfdt` del primer `moof`
  sobre el timescale del init).
- **Va 5-10 s por detrás del reloj**, es decir, ~12 s por detrás de lo que el player necesita al empezar el pod (10 s
  de segmento + ~5 de publicación − la latencia del player).

**Qué hace el player de Twitch con esos segmentos** (diez cortes falsos y tres midrolls reales, todos en Playwright sin
sesión iniciada):

- En la **misma calidad** coloca cada segmento por sus marcas de tiempo: lo ya visto no añade nada y se queda parado
  hasta que la grabación le alcanza (14:03Z: 6,5 s + 6 s de buffering y luego el buffer entre 9,3 y 0,2 s).
- Tras un **cambio de calidad** o un **`EXT-X-DISCONTINUITY`** lo coloca a continuación de lo que tiene y lo
  reproduce entero. De ahí la entrada: discontinuidad delante del primer segmento → se ven otra vez los últimos
  10-16 s y eso es el colchón del resto del pod (14:18Z y 14:33Z: buffer de 0,7 a 9,6 s, 0 s parado, entre 2,7 y 12,6 s
  después, `verify` => `BLOCKED`).
- **El fechado importa.** Con el `PROGRAM-DATE-TIME` real del contenido, un primer segmento que empezaba 21 s atrás
  fue rechazado con `PlayerRecoverableError "Outside live window"` (ibai; 12 s atrás pasaba). Fechado como si fuese
  lo siguiente a lo que el player tiene (`VOD_SHAPE.pdt = 'next'`, que es como fecha Twitch el contenido tras sus
  propios pods) pasa siempre.
- Al entrar, con calidad automática, **baja un segmento a 480p** (su ABR ve un segmento de 10 s con 1 s de buffer) y
  vuelve: por eso la numeración es una sola para todas las calidades (los VOD se cortan igual) y la calidad se
  empareja por nombre **y si no por resolución** (teshrak: `480p30` en el directo, `480p` en el VOD; sin eso la
  entrada se hacía dos veces y el player se quedó 18 s parado).
- Con `TARGETDURATION` 10 el player pide la playlist cada ~10 s: el fin del pod se nota hasta 10 s tarde, sin coste.
- Al volver queda 10-25 s por detrás del directo y recupera solo a 1,03x.

**Cómo está hecho** (`src/twitch/worker.js`: `requestVodAccess`, `vodList`, `serveVod`, `vodExit`, `mediaStart`):
se pide al cargar el canal y de nuevo antes de cada midroll si no había; en la cadena va **después** de un respaldo
limpio, el anunciado y el `held`, y **antes** de los tipos de 360p y de los blancos; una vez en la grabación se queda
hasta que la página suelta el pod (no se piden tokens de respaldo entretanto). La playlist crece desde el segmento de
entrada sin deslizar. La vuelta: `vodExit` lee dónde empieza el primer segmento de la página y busca el que empieza
donde acabó la grabación; ese recibe el número siguiente (`liveAhead`). Si un segmento no se puede leer, cuenta por
longitudes (exacto en canales regulares). No hay grabación que usar cuando: el canal no archiva (zeling), el VOD es de
suscriptores (usher 403: esportmaniacos), va más de 40 s por detrás, o lleva 45 s sin crecer; entonces el pod es el
de antes (blancos). `window.__adblockTwitch.fakeBreak(segundos[, forma])` sirve la grabación sin esperar a un midroll
y `test/twitch-recording.mjs` lo mide en Playwright; `test/twitch-recording-clock.mjs` dice si un canal tiene
grabación y si el reloj cuadra.

**Lo descartado ese día, con medida:** las **sesiones anónimas "calientes"** (lo que proponía
`bragon9/twitch-block-delta`: una sesión sin cuenta ni device id abierta a las 13:42Z recibió entero el midroll de
las 13:48Z, 64 segmentos de anuncio: el corte es de canal); **`picture-by-picture`**, también el master que pide la
propia página (`ads` en los cuatro midrolls reales de reventxz de ese día, sin sesión); `site@android`/`ps4`/`ios` (los logs de
cuentas afectadas en Purple #113 y TTV-AB #117); tokens nuevos o recargas durante el pod (cada uno trae su anuncio);
los proxies de solo master (muertos desde noviembre, ttv-lol-pro #443). La misma idea del VOD la propusieron el día 4
dos forks Android de Xtra ("live archive fill"), sin medidas de campo; ningún bloqueador de navegador la tenía.

**Sin hacer, y es decisión de Fran:** para los VOD de suscriptores la ruta de CloudFront se puede sacar de
`video.seekPreviewsURL` sin token (lo que hace TwitchNoSub). Es saltarse una restricción que el canal ha puesto, aunque
sea para ver el directo que ya es público: **se le pregunta antes**, no se añade de paso.

**Why:** es la única fuente sin anuncios por construcción; todo lo demás era buscar un tipo de token que Twitch aún no
hubiese cerrado. Y lo que hace el player con un segmento (por marca de tiempo o a continuación) no se deduce, se mide.

**How to apply:** si un corte servido por la grabación va mal, `npm run records` enseña `recording=N`, `vodUsed`
(`again` = segundos repetidos, `exact`), `vodExit` (`corrected` = lo que el reloj corrigió a la cuenta) y los parones;
lo primero es reproducirlo con `test/twitch-recording.mjs --twitch=<canal> [--pin=<calidad>]`. Si Twitch retrasa o
firma los VOD, la fuente se acaba: `test/twitch-recording-clock.mjs` lo dice en un minuto. No volver a probar las
fuentes descartadas sin un dato nuevo. Relacionado: [[twitch-live-sequence-y-el-cambio-del-19-de-noviembre]],
[[pendientes]].
