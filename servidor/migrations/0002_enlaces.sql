-- Códigos QR temporales: caducan solos y solo se pueden usar una vez
CREATE TABLE pairs (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  expires INTEGER NOT NULL
);
