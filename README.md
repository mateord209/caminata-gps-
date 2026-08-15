# Sendero — recordatorio de pararte a caminar

App con recordatorio por vibración a intervalos personalizables, seguimiento de
distancia por GPS y conteo de pasos por acelerómetro, con login guardado en
Firebase. Un solo código fuente (`www/`) sirve para **web**, **Android** e
**iOS** gracias a [Capacitor](https://capacitorjs.com).

## 0. Requisitos

- [Node.js](https://nodejs.org) 18 o superior instalado.
- Un proyecto de Firebase ya creado (Auth por correo/contraseña + Firestore
  habilitados). Si no lo tienes, pídeme la guía paso a paso.
- Para compilar Android: [Android Studio](https://developer.android.com/studio).
- Para compilar iOS: una Mac con [Xcode](https://developer.apple.com/xcode/)
  (Apple no permite compilar apps de iOS desde Windows/Linux).

## 1. Abrir el proyecto

Abre la carpeta `caminata-app` en VS Code y abre una terminal integrada
(`Ctrl+ñ` / `Cmd+ñ`) dentro de esa carpeta.

## 2. Instalar dependencias

```bash
npm install
```

## 3. Probarlo como página web normal

```bash
npm start
```

Abre `http://localhost:8080` en el navegador (o desde el celular en la misma
red usando la IP de tu computador). La primera vez te pedirá pegar el
`firebaseConfig` de tu proyecto.

## 4. Generar el proyecto de Android

```bash
npm run cap:add:android
npm run cap:sync
npm run cap:open:android
```

Esto crea la carpeta `android/` y abre Android Studio. Desde ahí puedes correr
la app en un emulador o en tu celular conectado por USB (con depuración USB
activada), y generar el `.apk`/`.aab` para instalar o publicar.

## 5. Generar el proyecto de iOS (requiere Mac)

```bash
npm run cap:add:ios
npm run cap:sync
npm run cap:open:ios
```

Esto crea la carpeta `ios/` y abre Xcode. Desde ahí puedes correr la app en el
simulador o en tu iPhone (necesitas una cuenta de Apple Developer para
instalarla en un dispositivo físico o publicarla en la App Store).

## 6. Cada vez que edites el código en `www/`

Vuelve a sincronizar antes de abrir Android Studio/Xcode:

```bash
npm run cap:sync
```

## Notas importantes

- **Vibración en iOS**: Safari/iOS no soporta la API web de vibración. Por
  eso el proyecto ya incluye `@capacitor/haptics`: cuando corre como app
  nativa (Android o iOS empaquetados con Capacitor), usa vibración nativa
  real. En el navegador normal (web), la vibración solo funciona en Android/Chrome.
- **Permisos**: la primera vez que uses "Iniciar seguimiento" el sistema
  pedirá permiso de ubicación (y de movimiento en iOS). Debes aceptarlos para
  que el GPS y los pasos funcionen.
- **Firebase Firestore en modo de prueba** expira a los 30 días. Antes de
  publicar la app de verdad, ajusta las reglas de seguridad en la consola de
  Firebase.
