# Flota ATG (Supabase + GitHub Pages)

## 1. Supabase
1. **SQL Editor**: pegue todo `supabase/tablas.sql` y pulse *Run*.
2. **Edge Functions → Deploy a new function (Via Editor)**: nombre `acceso`, pegue `supabase/acceso.ts` y publique.
3. En los ajustes de la función, **desactive "Verify JWT"** (la función revisa la sesión por sí misma).
4. **Edge Functions → Secrets**: cree `MAESTRO_CLAVE` con la contraseña inicial del maestro (larga).
5. **Authentication**: desactive el registro de usuarios nuevos (*Allow new users to sign up*).

## 2. Configurar
En `config.js` ponga la *Project URL* y la clave *publishable* (botón **Connect**).
Copie su logo en esta carpeta con el nombre `Logo_atg.png`.

## 3. GitHub Pages (desde Git Bash)
```bash
git init
git add .
git commit -m "Flota ATG con Supabase"
git branch -M main
git remote add origin https://github.com/SU_USUARIO/flota-atg-web.git
git push -u origin main
```
En GitHub: **Settings → Pages → Deploy from a branch → main / (root)**.

Entre con `Operaciones ATG` y la contraseña de `MAESTRO_CLAVE`.
