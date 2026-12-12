// =============================================================================
// firebase-config.js
// Arquivo de configuração central do Firebase.
// Inicializa o app e exporta as instâncias do Firestore e Storage.
// =============================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// =============================================================================
// ⚠️  ATENÇÃO: INSIRA SUAS CREDENCIAIS DO FIREBASE ABAIXO
// Para obter essas credenciais:
// 1. Acesse https://console.firebase.google.com/
// 2. Selecione seu projeto (ou crie um novo)
// 3. Vá em Configurações do Projeto > Seus apps > SDK de configuração
// 4. Copie e cole o objeto firebaseConfig abaixo
// =============================================================================
const firebaseConfig = {
  apiKey:            "COLE_SUA_API_KEY_AQUI",
  authDomain:        "COLE_SEU_AUTH_DOMAIN_AQUI",
  projectId:         "COLE_SEU_PROJECT_ID_AQUI",
  storageBucket:     "COLE_SEU_STORAGE_BUCKET_AQUI",
  messagingSenderId: "COLE_SEU_MESSAGING_SENDER_ID_AQUI",
  appId:             "COLE_SEU_APP_ID_AQUI",
};
// =============================================================================

// Inicializa o Firebase App
const app = initializeApp(firebaseConfig);

// Exporta apenas o Firestore (Storage não é necessário no plano Spark)
export const db   = getFirestore(app);
export const auth = getAuth(app);
