import { VAULT_FILE } from '../folder.js';
import { folderConnection } from '../vault.js';
import { language } from '../language.js';

const label = (ko, en) => language === 'ko' ? ko : en;

// Chrome only exposes the selected directory's name and relative paths.
function inFolder(directory, path) {
  if (!directory.nativePath) return directory.name + '/' + path;
  const root = directory.nativePath;
  const separator = root.startsWith('/') ? '/' : '\\';
  return root.replace(/[\\/]$/, '') + separator + path.split('/').join(separator);
}

export function bindMemoLocation(footer) {
  const button = document.createElement('button');
  button.id = 'memo-location';
  button.type = 'button';
  footer.querySelector('#save-state').after(button);
  let revision = 0;
  let value;
  let caption;
  let timer;

  function display(text, path = '', action = '') {
    clearTimeout(timer);
    caption = text;
    value = path;
    button.disabled = !path;
    button.textContent = text;
    button.title = action ? text + ' · ' + action : text;
    button.setAttribute('aria-label', label('저장 위치', 'Save location') + ' · ' + button.title);
  }

  button.addEventListener('click', async () => {
    const current = revision;
    let message;
    try {
      await navigator.clipboard.writeText(value);
      message = label('복사했습니다', 'Copied');
    } catch {
      message = label('복사하지 못했습니다', 'Copy failed');
    }
    if (current !== revision) return;
    clearTimeout(timer);
    button.textContent = message;
    timer = setTimeout(() => { button.textContent = caption; }, 1600);
  });

  async function show(memo, encrypted) {
    const current = ++revision;
    const connection = folderConnection();
    if (!connection || !memo) return display(label('아직 저장하지 않음', 'Not saved yet'));
    const { directory, profile } = connection;
    const vault = encrypted ? label('암호화 저장소', 'Encrypted vault') : label('저장소', 'Vault');
    if (profile) return display(label('이 기기 프로필', 'Local profile') + (encrypted ? ' · ' + vault : ''));
    const full = label('전체 경로 복사', 'Copy full path');
    const relative = label('폴더 기준 경로 복사', 'Copy folder-relative path');
    const name = label('파일 이름 복사', 'Copy file name');
    const path = !encrypted && memo.documentPath;
    if (!path) {
      const file = directory.fileSet ? directory.vault : directory;
      const target = directory.fileSet ? file.nativePath || file.name : inFolder(directory, VAULT_FILE);
      return display(vault + ' · ' + target, target, file.nativePath ? full : directory.fileSet ? name : relative);
    }
    if (memo.documentMissing) return display(label('연결 끊김', 'Missing') + ' · ' + path);
    if (!directory.fileSet) {
      const target = inFolder(directory, path);
      return display(target, target, directory.nativePath ? full : relative);
    }
    // FileSet keys may have a suffix added to distinguish same-named files.
    const linked = label('연결 파일', 'Linked file');
    display(linked + ' · ' + path);
    try {
      const handle = await directory.getFileHandle(path);
      if (current !== revision) return;
      const target = handle.nativePath || handle.name;
      const alias = !handle.nativePath && handle.name !== path ? ' (' + path + ')' : '';
      display(linked + ' · ' + target + alias, target, handle.nativePath ? full : name);
    } catch {
      if (current === revision) display(label('연결 끊김', 'Missing') + ' · ' + path);
    }
  }

  function showFile(file) {
    revision++;
    const path = file.handle?.nativePath || file.name;
    display(path, path, file.handle?.nativePath ? label('전체 경로 복사', 'Copy full path') : label('파일 이름 복사', 'Copy file name'));
  }

  return { show, showFile, reset() { revision++; display(''); } };
}
