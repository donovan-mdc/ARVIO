SF Pro for ARVIO (Settings > Home and appearance > Font > SF Pro)

Apple's licence does not allow ARVIO to ship SF Pro. If you are licensed to use it,
download it from https://developer.apple.com/fonts/ and copy the static font files
into this folder on your ARVIO server, keeping Apple's file names:

  SF-Pro-Text-Light.otf  SF-Pro-Text-Regular.otf  SF-Pro-Text-Medium.otf
  SF-Pro-Text-Semibold.otf  SF-Pro-Text-Bold.otf  SF-Pro-Text-Heavy.otf

(Node: this folder is web/fonts/sf-pro. Docker TV image: webos/fonts/sf-pro is mounted
at /app/fonts/sf-pro. Or set ARVIO_SF_PRO_DIR.) Files are read at request time: no rebuild needed. SF-Pro.ttf (the variable font)
also works in modern browsers, but LG webOS 4.x cannot render variable fonts, so use
the static .otf files for TVs. Until the files are present, ARVIO falls back to Inter.
