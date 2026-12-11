import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";

import {
  getFirestore,
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

import {
  getStorage,
  ref,
  uploadBytesResumable,
  getDownloadURL
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-storage.js";

import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

const $ = id => document.getElementById(id);

let currentUser = null;
let userProfileData = {
  bio: "",
  photoURL: "",
  coverURL: ""
};
const membersCache = {};
let currentView = "feed";
let allPosts = [];
let activeCommentPost = null;
let authMode = "login";
let stopPosts = null;
let stopComments = null;

const MAX_SIZES = {
  image: 10 * 1024 * 1024,  // 10 MB
  book: 25 * 1024 * 1024,   // 25 MB
  music: 100 * 1024 * 1024, // 100 MB
  video: 100 * 1024 * 1024  // 100 MB
};

const ACCEPT_BY_TYPE = {
  music: "audio/*",
  video: "video/*",
  image: "image/*",
  book: "application/pdf,.pdf"
};

const HINTS_BY_TYPE = {
  music: "Músicas/áudio (ex.: MP3, WAV, OGG) até 100 MB.",
  video: "Vídeos/filmes (ex.: MP4, WEBM) até 100 MB.",
  image: "Fotos/imagens (ex.: JPG, PNG, WEBP) até 10 MB.",
  book: "Livros em PDF até 25 MB."
};

const titles = {
  feed: ["Publicações", "O que está a acontecer na FACEANGOLA."],
  music: ["Música", "Descobre, ouve e baixa músicas na FACEANGOLA."],
  videos: ["Vídeos / Filmes", "Vídeos e filmes partilhados na FACEANGOLA."],
  images: ["Fotos", "Fotos e imagens da comunidade."],
  books: ["Livros PDF", "Livros e documentos em PDF partilhados na FACEANGOLA."],
  saved: ["Guardados", "As tuas publicações guardadas."],
  profile: ["Meu perfil", "A tua foto de perfil, capa, descrição e publicações."]
};

function toast(message) {
  const el = $("toast");
  if (!el) return;

  el.textContent = message;
  el.classList.add("show");

  setTimeout(() => {
    el.classList.remove("show");
  }, 2800);
}

function on(id, event, callback) {
  const el = $(id);
  if (el) el.addEventListener(event, callback);
}

/* FORMATAÇÃO SEGURA + CÓDIGOS DE LETRAS AZUIS */

function safeText(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function formatBlueText(raw = "") {
  let escaped = safeText(raw);

  // 1. Código [azul]texto[/azul]
  escaped = escaped.replace(
    /\[azul\]([\s\S]*?)\[\/azul\]/gi,
    '<span class="blue-text">$1</span>'
  );

  // 2. Hashtags (#palavra) em azul e clicáveis
  escaped = escaped.replace(
    /(^|\s)(#[a-zA-ZÀ-ÿ0-9_]+)/g,
    '$1<span class="hashtag-link" data-hashtag="$2">$2</span>'
  );

  // 3. Menções (@nome) em azul
  escaped = escaped.replace(
    /(^|\s)(@[a-zA-ZÀ-ÿ0-9._-]+)/g,
    '$1<span class="mention-text">$2</span>'
  );

  return escaped;
}

function renderAvatarContent(el, photoURL, fallbackText) {
  if (!el) return;
  if (photoURL && validHttpUrl(photoURL)) {
    el.innerHTML = `<img src="${safeText(photoURL)}" alt="Foto de perfil">`;
  } else {
    el.textContent = fallbackText;
  }
}

/* COMPOSITOR E TIPO DE FICHEIRO */

function syncComposerByType() {
  const type = $("postType").value;
  const hasMedia = type !== "text";

  $("fileFieldWrapper").hidden = !hasMedia;
  $("allowDownloadWrapper").hidden = !hasMedia;

  if (hasMedia) {
    $("mediaFile").accept = ACCEPT_BY_TYPE[type] || "*/*";
    $("fileHint").textContent = HINTS_BY_TYPE[type] || "";
  } else {
    $("mediaFile").value = "";
    $("fileHint").textContent = "";
    $("uploadStatus").textContent = "";
  }
}

function sanitizeFileName(name = "ficheiro") {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);
}

function uploadMediaFile(file, type, folder = "uploads", onProgress = null) {
  return new Promise((resolve, reject) => {
    const maxSize = MAX_SIZES[type] || 100 * 1024 * 1024;
    if (file.size > maxSize) {
      const mb = Math.round(maxSize / (1024 * 1024));
      reject(new Error(`O ficheiro excede o limite de ${mb} MB.`));
      return;
    }

    if (type === "book" && file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      reject(new Error("Para livros, escolhe um ficheiro PDF (.pdf)."));
      return;
    }

    const safeName = `${Date.now()}_${sanitizeFileName(file.name)}`;
    const storageRef = ref(storage, `${folder}/${currentUser.uid}/${safeName}`);
    const task = uploadBytesResumable(storageRef, file, {
      contentType: type === "book" && !file.type ? "application/pdf" : file.type
    });

    task.on(
      "state_changed",
      snapshot => {
        const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
        if (onProgress) onProgress(pct);
      },
      error => {
        reject(error);
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({
            downloadUrl,
            fileName: file.name
          });
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

/* PERFIL (CAPA, FOTO DE PERFIL E DESCRIÇÃO) */

async function loadUserProfile(user) {
  if (!user) {
    userProfileData = { bio: "", photoURL: "", coverURL: "" };
    renderProfileCard();
    return;
  }

  userProfileData = {
    bio: "",
    photoURL: user.photoURL || "",
    coverURL: ""
  };

  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists()) {
      const data = snap.data();
      userProfileData.bio = data.bio || "";
      userProfileData.photoURL = data.photoURL || user.photoURL || "";
      userProfileData.coverURL = data.coverURL || "";
    }
  } catch (error) {
    console.error("ERRO AO CARREGAR PERFIL:", error);
  }

  updateUserInterface(user);
  renderProfileCard();
}

function renderProfileCard() {
  const card = $("profileCard");
  if (!card) return;

  if (currentView !== "profile" || !currentUser) {
    card.hidden = true;
    return;
  }

  card.hidden = false;

  const displayName = currentUser.displayName || currentUser.email || "Utilizador FACEANGOLA";
  const initial = displayName[0]?.toUpperCase() || "FA";

  $("profileDisplayName").textContent = displayName;
  $("profileBioText").innerHTML = userProfileData.bio
    ? formatBlueText(userProfileData.bio)
    : "Sem descrição ainda. Toca em Editar perfil para adicionar.";

  renderAvatarContent($("profileAvatarLarge"), userProfileData.photoURL, initial);

  const coverEl = $("profileCover");
  if (userProfileData.coverURL && validHttpUrl(userProfileData.coverURL)) {
    coverEl.style.backgroundImage = `url("${encodeURI(userProfileData.coverURL)}")`;
  } else {
    coverEl.style.backgroundImage = "";
  }
}

function openEditProfile() {
  if (!currentUser) {
    openAuth();
    return;
  }
  $("profileNameInput").value = currentUser.displayName || "";
  $("profileBioInput").value = userProfileData.bio || "";
  $("avatarFileInput").value = "";
  $("coverFileInput").value = "";
  $("profileSaveStatus").textContent = "";
  $("editProfileForm").hidden = false;
}

async function saveUserProfile(event) {
  event.preventDefault();
  if (!currentUser) return;

  const newName = $("profileNameInput").value.trim();
  const newBio = $("profileBioInput").value.trim();
  const avatarFile = $("avatarFileInput").files?.[0] || null;
  const coverFile = $("coverFileInput").files?.[0] || null;

  if (!newName) {
    toast("Escreve o teu nome de perfil.");
    return;
  }

  $("saveProfileBtn").disabled = true;
  $("profileSaveStatus").textContent = "A guardar alterações do perfil...";

  try {
    let photoURL = userProfileData.photoURL || "";
    let coverURL = userProfileData.coverURL || "";

    if (avatarFile) {
      const uploadedAvatar = await uploadMediaFile(
        avatarFile,
        "image",
        "profiles",
        pct => { $("profileSaveStatus").textContent = `A enviar foto de perfil: ${pct}%`; }
      );
      photoURL = uploadedAvatar.downloadUrl;
    }

    if (coverFile) {
      const uploadedCover = await uploadMediaFile(
        coverFile,
        "image",
        "covers",
        pct => { $("profileSaveStatus").textContent = `A enviar foto de capa: ${pct}%`; }
      );
      coverURL = uploadedCover.downloadUrl;
    }

    await updateProfile(currentUser, {
      displayName: newName,
      photoURL: photoURL || null
    });

    await setDoc(
      doc(db, "users", currentUser.uid),
      {
        name: newName,
        bio: newBio,
        photoURL,
        coverURL,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );

    userProfileData = { bio: newBio, photoURL, coverURL };
    membersCache[currentUser.uid] = {
      name: newName,
      bio: newBio,
      photoURL,
      coverURL
    };

    updateUserInterface(auth.currentUser);
    renderProfileCard();
    $("editProfileForm").hidden = true;
    toast("Perfil atualizado com sucesso!");
  } catch (error) {
    console.error("ERRO AO GUARDAR PERFIL:", error);
    toast("Erro ao guardar perfil: " + error.message);
  } finally {
    $("saveProfileBtn").disabled = false;
    $("profileSaveStatus").textContent = "";
  }
}

async function openMemberProfile(post) {
  const uid = post.uid;
  const fallbackName = post.author || "Utilizador FACEANGOLA";
  const fallbackPhoto = post.authorPhoto || "";

  let data = membersCache[uid] || {
    name: fallbackName,
    bio: "",
    photoURL: fallbackPhoto,
    coverURL: ""
  };

  if (uid) {
    try {
      const snap = await getDoc(doc(db, "users", uid));
      if (snap.exists()) {
        const docData = snap.data();
        data = {
          name: docData.name || fallbackName,
          bio: docData.bio || "",
          photoURL: docData.photoURL || fallbackPhoto,
          coverURL: docData.coverURL || ""
        };
        membersCache[uid] = data;
      }
    } catch (error) {
      console.error("ERRO AO ABRIR PERFIL DO MEMBRO:", error);
    }
  }

  $("memberName").textContent = data.name;
  $("memberBio").innerHTML = data.bio
    ? formatBlueText(data.bio)
    : "Este utilizador ainda não adicionou descrição.";

  renderAvatarContent(
    $("memberAvatar"),
    data.photoURL,
    (data.name || "FA")[0].toUpperCase()
  );

  const coverEl = $("memberCover");
  if (data.coverURL && validHttpUrl(data.coverURL)) {
    coverEl.style.backgroundImage = `url("${encodeURI(data.coverURL)}")`;
  } else {
    coverEl.style.backgroundImage = "";
  }

  const dialog = $("memberDialog");
  if (dialog && !dialog.open) {
    dialog.showModal();
  }
}

/* MENU */

function openMenu() {
  const authDialog = $("authDialog");
  if (authDialog?.open) {
    authDialog.close();
  }

  $("mainMenu").hidden = false;
  $("menuBackdrop").hidden = false;
  $("menuToggle").setAttribute("aria-expanded", "true");
}

function closeMenu() {
  $("mainMenu").hidden = true;
  $("menuBackdrop").hidden = true;
  $("menuToggle").setAttribute("aria-expanded", "false");
}

/* AUTENTICAÇÃO */

function openAuth() {
  closeMenu();

  const dialog = $("authDialog");
  $("authMessage").textContent = "";
  setAuthMode("login");

  if (!dialog.open) {
    dialog.showModal();
  }
}

function setAuthMode(mode) {
  authMode = mode;

  const registering = mode === "register";

  $("authTitle").textContent = registering
    ? "Criar conta na FACEANGOLA"
    : "Entrar na FACEANGOLA";

  $("authName").hidden = !registering;
  $("authName").required = registering;

  $("authSubmit").textContent = registering
    ? "Criar conta"
    : "Entrar";

  $("authSwitch").textContent = registering
    ? "Já tenho uma conta"
    : "Criar uma conta";

  const forgotButton = $("forgotPassword");
  if (forgotButton) {
    forgotButton.hidden = registering;
  }

  $("authMessage").textContent = "";
}

function updateUserInterface(user) {
  currentUser = user;

  $("authBanner").hidden = true;
  $("composer").hidden = !user;
  $("logoutBtn").hidden = !user;
  $("menuLogin").hidden = !!user;

  const name = user?.displayName || "Visitante";
  const initial = user?.displayName?.[0]?.toUpperCase() || "FA";
  const avatarUrl = userProfileData.photoURL || user?.photoURL || "";

  $("menuUserName").textContent = name;
  $("menuUserEmail").textContent = user?.email || "Entra na tua conta";

  renderAvatarContent($("headerAvatar"), avatarUrl, initial);
  renderAvatarContent($("menuAvatar"), avatarUrl, initial);
}

/* NAVEGAÇÃO */

function setView(view) {
  if (view === "profile" && !currentUser) {
    openAuth();
    return;
  }

  currentView = view;

  const info = titles[view] || titles.feed;

  $("viewTitle").textContent = info[0];
  $("viewSubtitle").textContent = info[1];

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle("active", button.dataset.view === view);
  });

  closeMenu();
  renderProfileCard();
  renderFeed();
}

/* PUBLICAÇÕES */

function listenPosts() {
  if (stopPosts) stopPosts();

  const postsQuery = query(
    collection(db, "posts"),
    orderBy("createdAt", "desc")
  );

  stopPosts = onSnapshot(
    postsQuery,
    snapshot => {
      allPosts = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

      renderFeed();
    },
    error => {
      console.error("ERRO AO CARREGAR PUBLICAÇÕES:", error);
      $("feed").innerHTML =
        '<p class="empty">Não foi possível carregar as publicações. Verifica as regras do Firestore.</p>';
    }
  );
}

function validHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function formatDate(timestamp) {
  if (!timestamp?.toDate) return "Agora";
  return timestamp.toDate().toLocaleString("pt-PT");
}

function renderDownloadButton(post, url, label = "⬇ Baixar ficheiro") {
  if (post.allowDownload === false) return "";
  const fileNameAttr = post.fileName ? ` download="${safeText(post.fileName)}"` : " download";
  return `<a class="download-link" href="${url}"${fileNameAttr} target="_blank" rel="noopener">${safeText(label)}</a>`;
}

function renderMediaHTML(post) {
  if (!post.mediaUrl || !validHttpUrl(post.mediaUrl)) return "";

  const url = safeText(post.mediaUrl);
  const isExternalPlatform = /youtube\.com|youtu\.be|spotify\.com|soundcloud\.com/i.test(post.mediaUrl);

  if (post.type === "image") {
    return `
      <img class="post-media" src="${url}" alt="Foto publicada" loading="lazy">
      ${renderDownloadButton(post, url, "⬇ Baixar foto")}
    `;
  }

  if (post.type === "video") {
    if (isExternalPlatform) {
      return `<a class="media-link" href="${url}" target="_blank" rel="noopener">▶ Abrir vídeo/filme externo</a>`;
    }
    return `
      <video class="post-media" controls preload="metadata">
        <source src="${url}">
        O teu navegador não suporta vídeo.
      </video>
      ${renderDownloadButton(post, url, "⬇ Baixar vídeo/filme")}
    `;
  }

  if (post.type === "music") {
    if (isExternalPlatform) {
      return `<a class="media-link" href="${url}" target="_blank" rel="noopener">🎵 Ouvir música externa</a>`;
    }
    return `
      <audio class="post-audio" controls preload="metadata">
        <source src="${url}">
        O teu navegador não suporta áudio.
      </audio>
      ${renderDownloadButton(post, url, "⬇ Baixar música")}
    `;
  }

  if (post.type === "book") {
    const titleLabel = post.fileName ? safeText(post.fileName) : "Livro PDF";
    return `
      <div class="book-box">
        <strong>📚 ${titleLabel}</strong>
        <a class="media-link" href="${url}" target="_blank" rel="noopener">📖 Ler / Abrir PDF</a>
        ${renderDownloadButton(post, url, "⬇ Baixar livro PDF")}
      </div>
    `;
  }

  return "";
}

async function getLiked(postId) {
  if (!currentUser) return false;
  const ref = doc(db, "posts", postId, "likes", currentUser.uid);
  const snap = await getDoc(ref);
  return snap.exists();
}

async function renderFeed() {
  const feed = $("feed");
  if (!feed) return;

  let posts = [...allPosts];
  const search = $("searchInput").value.trim().toLowerCase();

  let savedIds = [];
  if (currentUser) {
    try {
      const savedSnapshot = await getDocs(
        collection(db, "users", currentUser.uid, "saved")
      );
      savedIds = savedSnapshot.docs.map(item => item.id);
    } catch (error) {
      console.error("ERRO AO CARREGAR GUARDADOS:", error);
    }
  }

  if (currentView === "music") {
    posts = posts.filter(post => post.type === "music");
  } else if (currentView === "videos") {
    posts = posts.filter(post => post.type === "video");
  } else if (currentView === "images") {
    posts = posts.filter(post => post.type === "image");
  } else if (currentView === "books") {
    posts = posts.filter(post => post.type === "book");
  } else if (currentView === "profile") {
    posts = posts.filter(post => post.uid === currentUser?.uid);
  } else if (currentView === "saved") {
    if (!currentUser) {
      feed.innerHTML = '<p class="empty">Entra na tua conta para ver os guardados.</p>';
      return;
    }
    posts = posts.filter(post => savedIds.includes(post.id));
  }

  if (search) {
    posts = posts.filter(post => {
      const searchable = `${post.text || ""} ${post.author || ""} ${post.fileName || ""} faceangola fa`.toLowerCase();
      return searchable.includes(search);
    });
  }

  if (!posts.length) {
    feed.innerHTML = '<p class="empty">Ainda não existem publicações nesta secção.</p>';
    return;
  }

  const likesStatus = await Promise.all(
    posts.map(post => getLiked(post.id).catch(() => false))
  );

  feed.innerHTML = "";

  posts.forEach((post, index) => {
    const liked = likesStatus[index];
    const saved = savedIds.includes(post.id);
    const isOwner = currentUser && post.uid === currentUser.uid;

    const article = document.createElement("article");
    article.className = "post";

    const typeLabels = {
      text: "Texto",
      music: "Música",
      video: "Vídeo / Filme",
      image: "Foto",
      book: "Livro PDF"
    };

    const cachedMember = post.uid ? membersCache[post.uid] : null;
    const effectivePhoto = cachedMember?.photoURL || post.authorPhoto || "";
    const effectiveName = cachedMember?.name || post.author || "Utilizador FACEANGOLA";

    const avatarHtml = effectivePhoto && validHttpUrl(effectivePhoto)
      ? `<img src="${safeText(effectivePhoto)}" alt="Foto">`
      : safeText((effectiveName || "FA")[0].toUpperCase());

    article.innerHTML = `
      <div class="post-header">
        <button class="post-author-trigger" type="button" data-action="member" title="Ver perfil">
          <div class="avatar">${avatarHtml}</div>
          <div class="post-author">
            <strong>${safeText(effectiveName)}</strong>
            <small>${typeLabels[post.type] || "Publicação"} · ${formatDate(post.createdAt)}</small>
          </div>
        </button>

        ${isOwner ? `<button class="delete-btn" type="button" data-action="delete" title="Eliminar publicação">🗑️</button>` : ""}
      </div>

      ${post.text ? `<div class="post-text">${formatBlueText(post.text)}</div>` : ""}

      ${renderMediaHTML(post)}

      <div class="post-actions">
        <button class="action-btn ${liked ? "active" : ""}" type="button" data-action="like">♥ Gostar</button>
        <button class="action-btn" type="button" data-action="comment">💬 Comentar</button>
        <button class="action-btn ${saved ? "active" : ""}" type="button" data-action="save">🔖 Guardar</button>
      </div>
    `;

    article.querySelector('[data-action="member"]')
      .addEventListener("click", () => openMemberProfile(post));

    article.querySelector('[data-action="like"]')
      .addEventListener("click", () => toggleLike(post));

    article.querySelector('[data-action="comment"]')
      .addEventListener("click", () => openComments(post));

    article.querySelector('[data-action="save"]')
      .addEventListener("click", () => toggleSave(post));

    if (isOwner) {
      article.querySelector('[data-action="delete"]')
        .addEventListener("click", () => deletePost(post));
    }

    feed.appendChild(article);
  });
}

/* CRIAR E APAGAR PUBLICAÇÃO */

async function publishPost() {
  if (!currentUser) {
    openAuth();
    return;
  }

  const text = $("postText").value.trim();
  const type = $("postType").value;
  const file = $("mediaFile").files?.[0] || null;
  const typedUrl = $("mediaUrl").value.trim();
  const allowDownload = type === "text" ? false : $("allowDownload").checked;

  if (!text && !file && !typedUrl) {
    toast("Escreve algo, escolhe um ficheiro ou coloca um link.");
    return;
  }

  if (!file && typedUrl && !validHttpUrl(typedUrl)) {
    toast("O link deve começar por http:// ou https://");
    return;
  }

  $("publishBtn").disabled = true;
  $("uploadStatus").textContent = file ? "A preparar envio..." : "A publicar...";

  try {
    let finalUrl = typedUrl;
    let fileName = "";

    if (file) {
      const uploaded = await uploadMediaFile(
        file,
        type,
        "uploads",
        pct => { $("uploadStatus").textContent = `A enviar ficheiro: ${pct}%`; }
      );
      finalUrl = uploaded.downloadUrl;
      fileName = uploaded.fileName;
    }

    await addDoc(collection(db, "posts"), {
      uid: currentUser.uid,
      author: currentUser.displayName || currentUser.email,
      authorPhoto: userProfileData.photoURL || currentUser.photoURL || "",
      text,
      type,
      mediaUrl: finalUrl,
      fileName,
      allowDownload,
      createdAt: serverTimestamp()
    });

    $("postText").value = "";
    $("mediaUrl").value = "";
    $("mediaFile").value = "";
    $("postType").value = "text";
    $("allowDownload").checked = true;
    $("uploadStatus").textContent = "";
    syncComposerByType();

    toast("Publicação criada na FACEANGOLA!");
  } catch (error) {
    console.error("ERRO AO PUBLICAR:", error);
    $("uploadStatus").textContent = "";
    toast("Erro ao publicar: " + error.message);
  } finally {
    $("publishBtn").disabled = false;
  }
}

async function deletePost(post) {
  if (!currentUser || post.uid !== currentUser.uid) return;
  if (!confirm("Tens a certeza que queres eliminar esta publicação?")) return;

  try {
    await deleteDoc(doc(db, "posts", post.id));
    toast("Publicação eliminada.");
  } catch (error) {
    console.error("ERRO AO ELIMINAR:", error);
    toast("Não foi possível eliminar a publicação.");
  }
}

/* GOSTOS */

async function toggleLike(post) {
  if (!currentUser) {
    openAuth();
    return;
  }

  const likeRef = doc(db, "posts", post.id, "likes", currentUser.uid);

  try {
    const snap = await getDoc(likeRef);

    if (snap.exists()) {
      await deleteDoc(likeRef);
    } else {
      await setDoc(likeRef, {
        uid: currentUser.uid,
        createdAt: serverTimestamp()
      });
    }

    renderFeed();
  } catch (error) {
    console.error("ERRO NO GOSTO:", error);
    toast("Não foi possível atualizar o gosto.");
  }
}

/* GUARDAR PUBLICAÇÕES */

async function toggleSave(post) {
  if (!currentUser) {
    openAuth();
    return;
  }

  const saveRef = doc(db, "users", currentUser.uid, "saved", post.id);

  try {
    const snap = await getDoc(saveRef);

    if (snap.exists()) {
      await deleteDoc(saveRef);
      toast("Publicação retirada dos guardados.");
    } else {
      await setDoc(saveRef, {
        postId: post.id,
        createdAt: serverTimestamp()
      });
      toast("Publicação guardada!");
    }

    renderFeed();
  } catch (error) {
    console.error("ERRO AO GUARDAR:", error);
    toast("Não foi possível guardar.");
  }
}

/* COMENTÁRIOS */

function openComments(post) {
  if (!currentUser) {
    openAuth();
    return;
  }

  activeCommentPost = post;
  $("commentsDialog").showModal();
  listenComments(post.id);
}

function listenComments(postId) {
  if (stopComments) stopComments();

  $("commentsList").innerHTML = '<p class="loading">A carregar comentários...</p>';

  const commentsQuery = query(
    collection(db, "posts", postId, "comments"),
    orderBy("createdAt", "asc")
  );

  stopComments = onSnapshot(
    commentsQuery,
    snapshot => {
      const list = $("commentsList");

      if (snapshot.empty) {
        list.innerHTML = '<p class="empty">Ainda não existem comentários.</p>';
        return;
      }

      list.innerHTML = snapshot.docs.map(item => {
        const comment = item.data();

        return `
          <div class="comment">
            <strong>${safeText(comment.author || "Utilizador")}</strong>
            <p>${formatBlueText(comment.text || "")}</p>
            <small>${formatDate(comment.createdAt)}</small>
          </div>
        `;
      }).join("");
    },
    error => {
      console.error("ERRO NOS COMENTÁRIOS:", error);
      $("commentsList").innerHTML = '<p class="empty">Erro ao carregar comentários.</p>';
    }
  );
}

async function sendComment(event) {
  event.preventDefault();

  if (!currentUser || !activeCommentPost) return;

  const text = $("commentInput").value.trim();
  if (!text) return;

  try {
    await addDoc(
      collection(db, "posts", activeCommentPost.id, "comments"),
      {
        uid: currentUser.uid,
        author: currentUser.displayName || currentUser.email,
        text,
        createdAt: serverTimestamp()
      }
    );

    $("commentInput").value = "";
    toast("Comentário enviado!");
  } catch (error) {
    console.error("ERRO AO ENVIAR COMENTÁRIO:", error);
    toast("Erro ao enviar comentário.");
  }
}

/* ENTRAR E CRIAR CONTA */

async function submitAuth(event) {
  event.preventDefault();

  const email = $("authEmail").value.trim();
  const password = $("authPassword").value;
  const name = $("authName").value.trim();

  $("authMessage").textContent = "";

  if (!email || !password) {
    $("authMessage").textContent = "Preenche o email e a palavra-passe.";
    return;
  }

  if (authMode === "register" && !name) {
    $("authMessage").textContent = "Escreve o teu nome.";
    return;
  }

  $("authSubmit").disabled = true;
  $("authSubmit").textContent = "A processar...";

  try {
    if (authMode === "register") {
      const result = await createUserWithEmailAndPassword(auth, email, password);

      await updateProfile(result.user, {
        displayName: name
      });

      await setDoc(doc(db, "users", result.user.uid), {
        name,
        bio: "",
        photoURL: "",
        coverURL: "",
        createdAt: serverTimestamp()
      });

      updateUserInterface(auth.currentUser);
      toast("Conta criada na FACEANGOLA! Já podes personalizar o teu perfil e publicar.");
    } else {
      await signInWithEmailAndPassword(auth, email, password);
      toast("Sessão iniciada na FACEANGOLA!");
    }

    $("authDialog").close();
    $("authForm").reset();
  } catch (error) {
    console.error("ERRO FIREBASE NA AUTENTICAÇÃO:", error);
    $("authMessage").textContent = traduzErro(error.code);
  } finally {
    $("authSubmit").disabled = false;
    $("authSubmit").textContent = authMode === "register" ? "Criar conta" : "Entrar";
  }
}

/* RECUPERAR PALAVRA-PASSE */

async function recuperarPassword() {
  const email = $("authEmail").value.trim();

  if (!email) {
    $("authMessage").textContent = "Escreve primeiro o teu email.";
    $("authEmail").focus();
    return;
  }

  try {
    await sendPasswordResetEmail(auth, email);
    $("authMessage").textContent =
      "Se a conta estiver registada, receberás um email com o link de recuperação. Verifica também o spam.";
  } catch (error) {
    console.error("ERRO NA RECUPERAÇÃO:", error);
    $("authMessage").textContent = traduzErro(error.code);
  }
}

/* MENSAGENS DE ERRO */

function traduzErro(code) {
  const messages = {
    "auth/email-already-in-use": "Este email já está registado.",
    "auth/invalid-email": "O email não é válido.",
    "auth/weak-password": "A palavra-passe deve ter pelo menos 6 caracteres.",
    "auth/invalid-credential": "Email ou palavra-passe incorretos.",
    "auth/user-not-found": "Não existe uma conta com este email.",
    "auth/wrong-password": "A palavra-passe está incorreta.",
    "auth/network-request-failed": "Verifica a tua ligação à internet.",
    "auth/too-many-requests": "Muitas tentativas. Tenta novamente mais tarde.",
    "auth/operation-not-allowed": "Ativa o método Email/Password no Firebase Authentication.",
    "auth/invalid-api-key": "A chave API do Firebase não é válida. Confirma o firebase-config.js.",
    "auth/api-key-not-valid.-please-pass-a-valid-api-key.": "A chave API do Firebase foi rejeitada. Confirma o firebase-config.js na Consola Firebase.",
    "auth/app-not-authorized": "Este domínio não está autorizado no Firebase Authentication.",
    "auth/configuration-not-found": "A configuração de autenticação não foi encontrada no Firebase."
  };

  return messages[code] || "Ocorreu um erro (" + (code || "desconhecido") + ").";
}

/* LIGAÇÕES DO MENU E PERFIL */

on("menuToggle", "click", openMenu);
on("menuClose", "click", closeMenu);
on("menuBackdrop", "click", closeMenu);

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("mainMenu").hidden) {
    closeMenu();
  }
});

on("homeLink", "click", event => {
  event.preventDefault();
  setView("feed");
});

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    setView(button.dataset.view);
  });
});

on("toggleEditProfileBtn", "click", openEditProfile);
on("cancelEditProfileBtn", "click", () => {
  $("editProfileForm").hidden = true;
});
on("editProfileForm", "submit", saveUserProfile);

/* LIGAÇÕES DA AUTENTICAÇÃO */

on("menuLogin", "click", openAuth);
on("bannerLogin", "click", openAuth);

on("headerAvatar", "click", () => {
  currentUser ? setView("profile") : openAuth();
});

on("authSwitch", "click", () => {
  setAuthMode(authMode === "login" ? "register" : "login");
});

on("authForm", "submit", submitAuth);
on("forgotPassword", "click", recuperarPassword);

on("logoutBtn", "click", async () => {
  try {
    await signOut(auth);
    closeMenu();
    setView("feed");
    toast("Sessão terminada.");
  } catch (error) {
    console.error("ERRO AO SAIR:", error);
    toast("Não foi possível sair.");
  }
});

/* PUBLICAÇÕES, CÓDIGOS AZUIS E COMENTÁRIOS */

document.querySelectorAll(".code-chip").forEach(chip => {
  chip.addEventListener("click", () => {
    const textarea = $("postText");
    if (!textarea) return;
    textarea.value += (textarea.value && !textarea.value.endsWith(" ") ? " " : "") + chip.dataset.insert;
    textarea.focus();
  });
});

document.addEventListener("click", event => {
  const hashtagEl = event.target.closest(".hashtag-link");
  if (hashtagEl) {
    $("searchInput").value = hashtagEl.dataset.hashtag;
    setView("feed");
    toast(`A filtrar por ${hashtagEl.dataset.hashtag}`);
  }
});

on("postType", "change", syncComposerByType);
on("publishBtn", "click", publishPost);
on("commentForm", "submit", sendComment);
on("searchInput", "input", renderFeed);

document.querySelectorAll("[data-close]").forEach(button => {
  button.addEventListener("click", () => {
    const dialog = $(button.dataset.close);
    if (dialog?.open) {
      dialog.close();
    }
  });
});

const commentsDialog = $("commentsDialog");

if (commentsDialog) {
  commentsDialog.addEventListener("close", () => {
    if (stopComments) {
      stopComments();
      stopComments = null;
    }
    activeCommentPost = null;
  });
}

/* INÍCIO DA FACEANGOLA */

syncComposerByType();
setAuthMode("login");
setView("feed");

onAuthStateChanged(
  auth,
  async user => {
    updateUserInterface(user);
    $("mainContent").hidden = false;
    await loadUserProfile(user);
    listenPosts();

    if (user) {
      const dialog = $("authDialog");
      if (dialog?.open) {
        dialog.close();
      }
    }
  },
  error => {
    console.error("ERRO AO VERIFICAR SESSÃO:", error);
    toast("Erro na autenticação: " + error.code);
  }
);
