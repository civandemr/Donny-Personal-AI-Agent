import { app, Menu, Tray, nativeImage } from 'electron'
import { getMainWindow } from './window'
import { getPreferences, setPreferences } from './db/preferences'

const TRAY_18 =
  'iVBORw0KGgoAAAANSUhEUgAAABIAAAASCAYAAABWzo5XAAAAlklEQVR42mNgGOrAGYh3AbEtpQb1APF/IG4d+gZpAHE0EEcCsTI5BjEC8UKoJmQ8nVSD1iJpBsXSXjQDiTLIE6r4H1o0e5JqUCdU8SQscotJMWgyVHEDFrlJpBiUClV8AU2cG4jvk2IQKxA/hGo4DMTJQJwOxGdJDSMQcADil1ii/z45CVIYiGuAeAsQbwLicmpmWtoDAKSSPSG3Nd3/AAAAAElFTkSuQmCC'

const TRAY_36 =
  'iVBORw0KGgoAAAANSUhEUgAAACQAAAAkCAYAAADhAJiYAAABHElEQVR42mNgGAWjYPCDDCBOGSyO2QnE/6F47UA7RhLJMTDMNeqgUQeNOmgoO0geiPOBeCkQHwDifUA8H4hTgViIng4SBOIZWCxDxn+AuJ0eDjIH4nsEHIMPU9VB6kD8igLHUN1Be7BY8BmIp0LTTSYQL6CXg8KxGL4eiEWxqNUA4uO0dtBWNIPPEJHlX9LSQb/QDA4lQk8prRykgsVgbiL06dLKQegGfyNSnxStHCSDxWAZIvTZ0TINvUAzuIQIPVNo6aDZaAZ/B2IDPOq9aZ3tzbAY/gpaPqGDTHqV1BNxWPIAiDcD8TYiqhaqV65bB1NdBgMLB5uDGKAl9WE8FoNC0mUgOoqgUjwCiIuAuACIg4FYejB3pUfB8AcA+1H1Twxru8AAAAAASUVORK5CYII='

let tray: Tray | null = null

function toggleWindow(): void {
  const win = getMainWindow()
  if (!win) return
  if (win.isVisible() && !win.isMinimized()) {
    win.hide()
  } else {
    win.show()
    win.focus()
  }
}

function buildMenu(): Menu {
  const prefs = getPreferences()
  return Menu.buildFromTemplate([
    {
      label: 'Show Donny',
      click: toggleWindow
    },
    { type: 'separator' },
    {
      label: 'Always on Top',
      type: 'checkbox',
      checked: prefs.alwaysOnTop,
      click: (item) => {
        setPreferences({ alwaysOnTop: item.checked })
        getMainWindow()?.setAlwaysOnTop(item.checked)
      }
    },
    {
      label: 'Launch at Login',
      type: 'checkbox',
      checked: prefs.launchAtLogin,
      click: (item) => {
        setPreferences({ launchAtLogin: item.checked })
        app.setLoginItemSettings({ openAtLogin: item.checked })
      }
    },
    { type: 'separator' },
    {
      label: 'Quit Donny',
      accelerator: 'CmdOrCtrl+Q',
      click: () => {
        app.quit()
      }
    }
  ])
}

export function createTray(): void {
  const icon = nativeImage.createFromBuffer(Buffer.from(TRAY_18, 'base64'))
  icon.addRepresentation({
    scaleFactor: 2,
    buffer: Buffer.from(TRAY_36, 'base64')
  })
  icon.setTemplateImage(true)

  tray = new Tray(icon)
  tray.setToolTip('Donny')
  tray.setContextMenu(buildMenu())
  tray.on('click', toggleWindow)
}

export function refreshTrayMenu(): void {
  if (!tray) return
  tray.setContextMenu(buildMenu())
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}
