import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'

const profileKey = 'indo-telur-dashboard-profile-v1'
const profileFields = [
  ['storeName', 'Nama toko', 100],
  ['storeAddress', 'Alamat toko', 160],
]
const defaultProfile = {
  name: 'Ibu Nasikah',
  storeName: 'Toko Indo Telur',
  storeAddress: 'Bontang',
  photo: '',
}

export function readDashboardProfile(scope = '') {
  try {
    const saved = JSON.parse(localStorage.getItem(profileKey + (scope ? ':' + scope : '')))
    const profile = { ...defaultProfile }
    for (const [key, , maxLength] of profileFields) {
      const value = saved?.[key]
      if (typeof value === 'string' && value.trim()) {
        profile[key] = value.trim().slice(0, maxLength)
      }
    }
    if (!saved?.storeAddress && profile.storeName === 'Toko Indo Telur · Bontang') {
      profile.storeName = defaultProfile.storeName
    }
    if (typeof saved?.photo === 'string' && saved.photo.startsWith('data:image/jpeg;base64,')) profile.photo = saved.photo
    return profile
  } catch {
    return { ...defaultProfile }
  }
}

export function saveDashboardProfile(profile, scope = '') {
  localStorage.setItem(profileKey + (scope ? ':' + scope : ''), JSON.stringify(profile))
}

export function ProfileAvatar({ profile }) {
  return (
    <span className="nota-avatar" aria-hidden="true">
      {profile.photo
        ? <img src={profile.photo} alt="" />
        : Array.from(profile.name.split(/\s+/).at(-1))[0]?.toLocaleUpperCase('id-ID')}
    </span>
  )
}

async function prepareProfilePhoto(file) {
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = source
    await image.decode()

    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 256
    const context = canvas.getContext('2d')
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 256, 256)
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
      side, side, 0, 0, 256, 256)
    return canvas.toDataURL('image/jpeg', 0.85)
  } finally {
    URL.revokeObjectURL(source)
  }
}

export function ProfileDialog({ profile, save, close }) {
  const dialog = useRef(null)
  const [photo, setPhoto] = useState(profile.photo)
  const [preparingPhoto, setPreparingPhoto] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal()
  }, [])

  async function choosePhoto(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setPreparingPhoto(true)
    try {
      setPhoto(await prepareProfilePhoto(file))
    } catch {
      setError('Foto tidak bisa dibuka. Pilih file JPG, PNG, atau WebP.')
    } finally {
      setPreparingPhoto(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const fields = Object.fromEntries(profileFields.map(([key]) => [key, form.get(key).trim()]))
    if (!fields.storeName || !fields.storeAddress) {
      setError('Isi nama dan alamat toko.')
      return
    }
    try {
      await save({ ...fields, photo })
      dialog.current.close()
    } catch {
      setError('Pengaturan tidak bisa disimpan di browser ini.')
    }
  }

  return (
    <dialog ref={dialog} className="nota-editor-dialog" aria-labelledby="nota-profile-title" onClose={close}>
      <form onSubmit={submit}>
        <header>
          <h2 id="nota-profile-title">Foto &amp; tampilan toko</h2>
          <button type="button" aria-label="Tutup" onClick={() => dialog.current.close()}>×</button>
        </header>
        <div className="nota-profile-fields">
          <div className="nota-profile-photo">
            <ProfileAvatar profile={{ ...profile, photo }} />
            <div>
              <label htmlFor="nota-profile-file">Foto profil</label>
              <input id="nota-profile-file" type="file" accept="image/jpeg,image/png,image/webp"
                disabled={preparingPhoto} onChange={choosePhoto} />
              {photo && <button className="nota-text-button" type="button" disabled={preparingPhoto}
                onClick={() => { setPhoto(''); setError('') }}>Hapus foto</button>}
            </div>
          </div>
          {profileFields.map(([key, label, maxLength]) => (
            <label key={key}>{label}
              <input name={key} maxLength={maxLength} defaultValue={profile[key]} required />
            </label>
          ))}
          {error && <p className="nota-backup-error" role="alert">{error}</p>}
          {Capacitor.isNativePlatform() && <button type="button" onClick={() => window.dispatchEvent(new Event('kasir:check-update'))}>Periksa pembaruan aplikasi</button>}
        </div>
        <footer>
          <button type="button" onClick={() => dialog.current.close()}>Batal</button>
          <button className="nota-primary" type="submit" disabled={preparingPhoto}>
            {preparingPhoto ? 'Menyiapkan foto…' : 'Simpan perubahan'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
