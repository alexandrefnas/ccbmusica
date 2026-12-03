import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

// Nao aceitar permissoes enviadas pela interface: sao definidas pelo servidor.
const ACESSOS_GESTOR = {
  candidatos: { read: true, create: true, update: true, delete: false },
  grupoExames: { read: true, create: true, update: true, delete: false },
  solicitacoes: { read: true, create: true, update: true, delete: false },
  exames: { read: true, create: true, update: true, delete: false },
  igrejas: { read: true, create: true, update: true, delete: false },
  instrumentos: { read: true, create: false, update: false, delete: false },
  criterios: { read: true, create: true, update: true, delete: false },
  setores: { read: false, create: false, update: false, delete: false },
  usuarios: { read: true, create: false, update: false, delete: false },
  logs: { read: false, create: false, update: false, delete: false },
};

// ACL personalizada: conjunto completo, com os 10 modulos e 4 acoes booleanas.
// Somente um Administrador pode enviar esta configuracao via callable.
function validarAcessosPersonalizados(valor: unknown): Record<string, Record<string, boolean>> {
  const modulos = [
    "candidatos", "grupoExames", "solicitacoes", "exames", "igrejas",
    "instrumentos", "criterios", "setores", "usuarios", "logs",
  ];
  const acoes = ["read", "create", "update", "delete"];
  const entrada = validarObjeto(valor, modulos);
  if (Object.keys(entrada).length !== modulos.length) {
    throw new HttpsError("invalid-argument", "Informe as permissoes de todos os modulos.");
  }

  const resultado: Record<string, Record<string, boolean>> = {};
  for (const modulo of modulos) {
    const crud = validarObjeto(entrada[modulo], acoes);
    if (Object.keys(crud).length !== acoes.length ||
        acoes.some((acao) => typeof crud[acao] !== "boolean")) {
      throw new HttpsError("invalid-argument", `Permissoes invalidas no modulo ${modulo}.`);
    }
    resultado[modulo] = {
      read: crud.read as boolean,
      create: crud.create as boolean,
      update: crud.update as boolean,
      delete: crud.delete as boolean,
    };
  }
  return resultado;
}
function validarObjeto(valor: unknown, campos: string[]): Record<string, unknown> {
  if (valor === null || typeof valor !== "object" || Array.isArray(valor)) {
    throw new HttpsError("invalid-argument", "Dados invalidos.");
  }
  const dados = valor as Record<string, unknown>;
  if (Object.keys(dados).some((campo) => !campos.includes(campo))) {
    throw new HttpsError("invalid-argument", "Campos nao autorizados.");
  }
  return dados;
}

function textoObrigatorio(valor: unknown, campo: string, tamanhoMaximo: number): string {
  if (typeof valor !== "string" || !valor.trim() || valor.trim().length > tamanhoMaximo) {
    throw new HttpsError("invalid-argument", `Campo invalido: ${campo}.`);
  }
  return valor.trim();
}

async function validarAdministrador(uid: string | undefined): Promise<void> {
  if (!uid) {
    throw new HttpsError("unauthenticated", "Usuario nao autenticado.");
  }
  const registro = await getFirestore().collection("usuarios").doc(uid).get();
  if (!registro.exists || registro.data()?.perfil !== "admin") {
    throw new HttpsError("permission-denied", "Somente Administrador pode gerenciar Gestores.");
  }
}

async function validarSetores(valor: unknown): Promise<string[]> {
  if (!Array.isArray(valor) || valor.length < 1 || valor.length > 50) {
    throw new HttpsError("invalid-argument", "Selecione de 1 a 50 setores.");
  }
  const ids: string[] = valor.map((id: unknown) => {
    if (typeof id !== "string" || !id.trim() || id !== id.trim() || id.length > 150) {
      throw new HttpsError("invalid-argument", "Identificador de setor invalido.");
    }
    return id;
  });
  if (new Set(ids).size !== ids.length) {
    throw new HttpsError("invalid-argument", "Nao repita setores.");
  }
  const db = getFirestore();
  const registros = await db.getAll(...ids.map((id) => db.collection("setores").doc(id)));
  if (registros.some((registro) => !registro.exists)) {
    throw new HttpsError("invalid-argument", "Um ou mais setores nao existem.");
  }
  return ids;
}

// Uso exclusivo do Administrador. Nao cria sessao secundaria no navegador.
export const criarGestor = onCall(async (request) => {
  await validarAdministrador(request.auth?.uid);

  const dados = validarObjeto(request.data, ["nome", "email", "senha", "idSetores", "acessos"]);
  const nome = textoObrigatorio(dados.nome, "nome", 160);
  const email = textoObrigatorio(dados.email, "email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError("invalid-argument", "E-mail invalido.");
  }
  if (typeof dados.senha !== "string" || dados.senha.length < 6 || dados.senha.length > 128) {
    throw new HttpsError("invalid-argument", "Senha invalida (6 a 128 caracteres).");
  }
  const idSetores = await validarSetores(dados.idSetores);
  // Sem ACL explicita, o novo Gestor recebe a configuracao padrao.
  const acessosGestor = dados.acessos === undefined
    ? ACESSOS_GESTOR
    : validarAcessosPersonalizados(dados.acessos);

  let uid: string;
  try {
    const novo = await getAuth().createUser({ email, password: dados.senha, displayName: nome });
    uid = novo.uid;
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "auth/email-already-exists") {
      throw new HttpsError("already-exists", "Este e-mail ja esta cadastrado.");
    }
    throw new HttpsError("invalid-argument", "Nao foi possivel criar a conta de acesso.");
  }

  try {
    await getFirestore().collection("usuarios").doc(uid).create({
      uid,
      nome,
      email,
      perfil: "gestor",
      idSetor: "",
      idComum: "",
      idSetores,
      acessos: acessosGestor,
    });
  } catch (_erro: unknown) {
    // Evita conta de autenticacao orfa em caso de falha na gravacao do perfil.
    try {
      await getAuth().deleteUser(uid);
    } catch (_erroLimpeza: unknown) {
      // A falha de limpeza deve ser tratada operacionalmente nos logs.
      console.error("Falha na limpeza de conta sem perfil (UID):", uid);
    }
    throw new HttpsError("internal", "Nao foi possivel concluir o cadastro do Gestor.");
  }

  return { uid };
});

// Atualiza nome, setores e, opcionalmente, as permissoes de um Gestor.
export const atualizarGestor = onCall(async (request) => {
  await validarAdministrador(request.auth?.uid);

  const dados = validarObjeto(request.data, ["uid", "nome", "idSetores", "acessos"]);
  const uid = textoObrigatorio(dados.uid, "uid", 150);
  const nome = textoObrigatorio(dados.nome, "nome", 160);
  const idSetores = await validarSetores(dados.idSetores);

  const ref = getFirestore().collection("usuarios").doc(uid);
  const atual = await ref.get();
  if (!atual.exists || atual.data()?.perfil !== "gestor") {
    throw new HttpsError("not-found", "Gestor nao encontrado.");
  }

  // Quando acessos nao sao enviados, mantem os anteriores inalterados.
  // Quando enviados, substitui o mapa completo somente apos validacao.
  const alteracoes = dados.acessos === undefined
    ? { nome, idSetores }
    : { nome, idSetores, acessos: validarAcessosPersonalizados(dados.acessos) };
  await ref.update(alteracoes);
  return { uid };
});
