/*
 * firebase-config.js – Vilket Firebase-projekt appen pratar med.
 *
 * Värdena är INTE hemliga. De måste finnas i appen för att alla användare ska
 * kunna logga in utan att ställa in något – precis som i alla Firebase-appar.
 * Vem som helst kan se dem i webbläsaren, men de ger ingen åtkomst till data:
 *   - Säkerhetsreglerna i Firestore (firestore.rules) gör att varje användare
 *     bara kan läsa och skriva sin EGEN data.
 *   - API-nyckeln är begränsad i Google Cloud Console till appens adress.
 */

export const firebaseConfig = {
  apiKey: 'AIzaSyAut-3aEWzfSAD9SOUN1jtIzVykIWvVC7k',
  authDomain: 'budget-71ce1.firebaseapp.com',
  projectId: 'budget-71ce1',
  storageBucket: 'budget-71ce1.firebasestorage.app',
  messagingSenderId: '725615444329',
  appId: '1:725615444329:web:e81f5ab801c233e5a9fdf8',
};
