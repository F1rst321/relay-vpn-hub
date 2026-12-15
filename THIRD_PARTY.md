# Компоненты Relay 0.1.23

У каждого из перечисленных проектов собственные условия использования. Лицензия Relay на них не распространяется. Оригинальные уведомления и тексты лицензий поставляются с приложением и в [архиве лицензий](https://github.com/F1rst321/relay-vpn-hub/releases/download/v0.1.23/Relay-licenses.zip).

## Сетевые компоненты

- **[Hiddify sing-box 1.13.0.h5](https://github.com/hiddify/hiddify-sing-box/releases/tag/v1.13.0.h5)**. Отдельная программа, GPL-3.0-or-later. [Исходники этой версии и файлы сборки](https://github.com/F1rst321/relay-vpn-hub/releases/download/v0.1.23/hiddify-sing-box-1.13.0.h5-source.zip) · [Репозиторий версии](https://github.com/hiddify/hiddify-sing-box/tree/v1.13.0.h5) · [GPLv3](https://www.gnu.org/licenses/gpl-3.0.html). В комплект Windows входит libcronet.dll. [Проект Chromium](https://chromium.googlesource.com/chromium/src/+/main/components/cronet/) · [лицензия Chromium](https://chromium.googlesource.com/chromium/src/+/main/LICENSE).
- **[Xray-core 26.11.9](https://github.com/XTLS/Xray-core/releases/tag/v26.11.9)**. Отдельная программа для совместимых профилей VLESS, [MPL 2.0](https://www.mozilla.org/en-US/MPL/2.0/). [Исходники этой версии и файлы сборки](https://github.com/F1rst321/relay-vpn-hub/releases/download/v0.1.23/Xray-core-26.11.9-source.zip) · [Репозиторий версии](https://github.com/XTLS/Xray-core/tree/v26.11.9). Сохранены уведомления поставщика, включая LICENSE-xray-Wintun.
- **[Zapret для Discord и YouTube](https://github.com/Flowseal/zapret-discord-youtube)** загружается пользователем отдельно. Его исполняемые файлы и драйверы в Relay.exe не входят. См. также [zapret](https://github.com/bol-van/zapret) и [WinDivert](https://reqrypt.org/windivert.html).

## Интерфейс и среда исполнения

- [Electron](https://github.com/electron/electron) и [Three.js](https://github.com/mrdoob/three.js) — MIT. Уведомления Chromium включены в LICENSES.chromium.html.
- [@noble/ciphers](https://github.com/paulmillr/noble-ciphers), [yauzl](https://github.com/thejoshwolfe/yauzl) и [pend](https://github.com/andrewrk/node-pend) — MIT.
- Текстура Марса от [Solar System Scope / INOVE](https://www.solarsystemscope.com/textures/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Изменены разрешение и цвет, создана художественная карта нормалей и добавлено освещение.
- Для совместимости с форматом Happ использовались сведения из [happ-decryptor](https://github.com/LeeeeT/happ-decryptor) и [hpwnr](https://github.com/Omegaplexx/hpwnr). Happ отдельно в поставку не входит.
