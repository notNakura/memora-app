<p align="center">
  <img src="design/logo/memora_isologo_positivo.svg" alt="Memora" width="220">
</p>

# Memora

Aplicación móvil de tarjetas de memoria con repetición espaciada para estudiantes universitarios. Proyecto del
Grupo 8 de Sistemas de Información III, Universidad Nacional Experimental de los Llanos Centrales «Rómulo Gallegos».

El servidor está en [memora-api](https://github.com/notNakura/memora-api).

## Qué hace

- Registro en tres pasos con verificación del correo por código e inicio de sesión.
- Varias instituciones por persona: unirse a una sección o institución con un código, registrar una institución
  y elegir la institución activa.
- Navegación según el rol: estudiante, profesor, administrador de la institución y administrador de área.
- Panel docente: secciones, solicitudes de ingreso, invitación con código y QR, desempeño de cada estudiante.
- Administración: áreas, usuarios, carga de la lista de inscritos (CSV), moderación y bitácora.
- Gestión académica: lapsos, materias, unidades y secciones.
- Funciona sin conexión: copia local en SQLite que se sincroniza con el servidor.
- Mazos y tarjetas de cuatro tipos, también con imagen e importados desde CSV.
- Repaso diario con FSRS, práctica libre, evaluación diagnóstica y Reto de dominio.
- Evaluaciones del profesor, con notas, plan de refuerzo y segunda oportunidad.
- Progreso, racha, insignias, avisos y recordatorio diario.

## Tecnologías

Expo SDK 58 (React Native 0.88, TypeScript), Expo Router, expo-sqlite, expo-secure-store, react-native-svg,
Reanimated, Jest y Testing Library.

## Cómo ejecutarla

Necesitas Node.js 22.13 o superior (si usas la versión 24, desde la 24.3) y el servidor
[memora-api](https://github.com/notNakura/memora-api) en marcha.

```bash
npm install
npm start          # abre Expo; escanea el QR con Expo Go o pulsa w para la versión web
npm test           # pruebas
npm run typecheck  # verificación de tipos
```

La aplicación usa `http://localhost:3000` como servidor. Para probarla en un teléfono, crea un archivo `.env` con la
IP de tu computadora en la red:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.10:3000
```

Los enlaces y QR de invitación (`<servidor>/u/CODIGO`) solo se aceptan si son de esa misma dirección, así que tiene que ser
igual a la variable `PUBLIC_URL` del servidor. Si la dirección cambia, hay que compilar la aplicación de nuevo.

## Instalable de prueba (Android)

GitHub genera un APK para probar en un teléfono:

1. En el repositorio, **Settings → Secrets and variables → Actions → Variables**, crea `MEMORA_API_URL` con la dirección del
   servidor. Tiene que empezar por `https://`, con su puerto si lo tiene, y ser igual a `PUBLIC_URL` del servidor.
2. Crea una etiqueta que empiece por `prueba-` en la versión que quieras probar:
   `git tag prueba-1 && git push origin prueba-1`.
3. En **Actions → Instalable de prueba (Android)**, abre la ejecución, descarga el archivo, descomprímelo y ábrelo en el
   teléfono. Android pide permiso para instalar aplicaciones de ese origen.

El nombre del archivo dice de qué commit salió. Está firmado con una clave pública de desarrollo: sirve para probar, no para
publicar en la tienda.

## Estructura

```
src/
  app/          rutas (Expo Router)
  features/     pantallas por módulo (auth, onboarding, profile, teacher, admin, academic…)
  components/   componentes compartidos (Button3D, Card3D, Memo…)
  services/     cliente del servidor, sincronización y almacenamiento seguro
  db/           migraciones de la base local
  theme/        colores, tipografía y medidas
docs/           producto, requerimientos, casos de uso, pantallas, FSRS, CSV, sincronización, navegación
database/       esquemas SQL (PostgreSQL y SQLite) y diccionario de datos
design/         maquetas HTML y PNG, logo, mascota, fuentes y tokens
```

## Integrantes

Justin Vegas, José Torres, José Yanez, Antonio Volcán, Yeimy Ortegano y Reinier Tocuyo.
