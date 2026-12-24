-- La contraseña nunca llega aquí: "auth" es la huella de una clave que el navegador calcula a partir de ella.
-- "box" es el código de la lista cifrado con otra clave que solo conoce el navegador.
CREATE TABLE accounts (
  user TEXT PRIMARY KEY,
  auth TEXT NOT NULL,
  list TEXT NOT NULL UNIQUE,
  box TEXT NOT NULL,
  created TEXT NOT NULL
);
