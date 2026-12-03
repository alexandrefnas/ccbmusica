import { ApplicationConfig, provideZoneChangeDetection, isDevMode } from '@angular/core';
import { provideRouter } from '@angular/router';

import { routes } from './app.routes';
// import {
//   provideClientHydration,
//   withEventReplay,
// } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
// import { firebaseConfig } from '../firebase.config';
import { firebaseConfig } from '../firebase.config';
import { provideFirebaseApp, initializeApp } from '@angular/fire/app';
import { provideAuth, getAuth, connectAuthEmulator } from '@angular/fire/auth';
import { provideFirestore, getFirestore, connectFirestoreEmulator } from '@angular/fire/firestore';
import { provideServiceWorker } from '@angular/service-worker';

// Etapa 5E.2E. NUNCA conectar a emuladores por engano fora do projeto DEMO.
// A configuracao real continua intocada em src/firebase.config.ts.
function ambienteDemoLocal(): boolean {
  if (firebaseConfig.projectId !== 'demo-ccbmusica-gestor-5e2c') return false;
  if (!isDevMode() || typeof window === 'undefined' ||
      !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    throw new Error('Ambiente DEMO permitido somente em localhost e modo desenvolvimento.');
  }
  return true;
}

export const appConfig: ApplicationConfig = {
  providers: [
    // 🔥 Aqui os providers do Firebase:
    provideFirebaseApp(() => initializeApp(firebaseConfig)),
    provideAuth(() => {
      const instancia = getAuth();
      if (ambienteDemoLocal()) {
        connectAuthEmulator(instancia, 'http://127.0.0.1:9099', { disableWarnings: true });
      }
      return instancia;
    }),
    provideFirestore(() => {
      const instancia = getFirestore();
      if (ambienteDemoLocal()) {
        connectFirestoreEmulator(instancia, '127.0.0.1', 8082);
      }
      return instancia;
    }),

    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    // provideClientHydration(withEventReplay()),
    provideAnimations(), provideServiceWorker('ngsw-worker.js', {
            enabled: !isDevMode(),
            registrationStrategy: 'registerWhenStable:30000'
          }),
  ],
};
