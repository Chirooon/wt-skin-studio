export type AppLanguage = 'en' | 'ru';

const key = 'app-language';
function savedLanguage(): AppLanguage {
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'en' || saved === 'ru') return saved;
  } catch { /* use the browser language */ }
  return navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

export const language = savedLanguage();
export function changeLanguage(value: AppLanguage) {
  try { localStorage.setItem(key, value); }
  catch { return; }
  location.reload();
}

const translations = new Map(
  `Edit cockpit|Редактировать кабину
Choose cockpit to edit|Выберите кабину для редактирования
This download contains more than one aircraft or skin.|В загрузке несколько самолётов или камуфляжей.
Opening cockpit…|Открытие кабины…
Downloading for cockpit editor…|Загрузка для редактора кабины…
Open this skin in the Live cockpit editor|Открыть этот камуфляж в редакторе кабины основной игры
Cockpit origin|Источник камуфляжа кабины
All origins|Все источники
Self-made|Свои
Downloaded via Studio|Скачано через Studio
Other local skins|Другие локальные камуфляжи
Stock templates|Стандартные шаблоны
Stock template|Стандартный шаблон
Other local|Другие локальные
No cockpit skins match these filters.|Нет камуфляжей кабины, подходящих под эти фильтры.
Studio sounds|Звуки Studio
Play sounds for downloads, installs, cockpit exports and merges.|Звуки для загрузок, установки, экспорта и объединения камуфляжей.
Success|Успешно
Selected:|Выбрано:
Search cockpit skins|Поиск камуфляжей кабины
Search aircraft or skin|Поиск самолёта или камуфляжа
Search exterior skins|Поиск внешних камуфляжей
Has a matching exterior|Есть подходящий внешний камуфляж
Same aircraft only|Только для того же самолёта
Pick a cockpit to see its matching exteriors.|Выберите кабину, чтобы увидеть подходящие внешние камуфляжи.
No skins match your search.|Ничего не найдено.
Select a skin to preview it.|Выберите камуфляж для предпросмотра.
Skin preview|Вид камуфляжа
Cockpit preview|Вид кабины
Aircraft image|Фото самолёта
matching exterior|подходящий внешний камуфляж
matching exteriors|подходящих внешних камуфляжей
Merge|Объединить
Merge skins|Объединение камуфляжей
Combine a cockpit and exterior for the same aircraft.|Объедините камуфляж кабины и внешний камуфляж для одного самолёта.
Cockpit skin|Камуфляж кабины
Exterior skin|Внешний камуфляж
Use a cockpit export from Studio.|Выберите камуфляж кабины, экспортированный из Studio.
Only skins for the same aircraft are listed.|Показаны только камуфляжи для того же самолёта.
Saves a new skin in War Thunder Live. The originals stay unchanged.|Новый камуфляж появится в папке UserSkins основной игры. Оригиналы не изменятся.
Open Live UserSkins|Открыть UserSkins основной игры
Create skin|Создать объединённый камуфляж
Combining skins…|Объединение камуфляжей…
No exterior skins found for this aircraft.|У этого самолёта нет установленных внешних камуфляжей.
Select a cockpit first|Сначала выберите кабину
Select an exterior skin|Выберите внешний камуфляж
No matching exterior|Нет подходящего внешнего камуфляжа
Reading Live UserSkins…|Чтение папки UserSkins…
Select a cockpit skin|Выберите камуфляж кабины
No cockpit skins found|Камуфляжи кабины не найдены
Export a cockpit skin from the 3D editor, then rescan.|Экспортируйте камуфляж кабины из 3D-редактора и повторите поиск.
Install an exterior skin for one of these aircraft, then rescan.|Установите внешний камуфляж для одного из этих самолётов и повторите поиск.
Could not load skins|Не удалось загрузить список камуфляжей
Copying textures and combining skin rules…|Копирование текстур и объединение настроек…
Created in Live UserSkins:|Создано в папке UserSkins:
Browse|Обзор
Installed|Установлено
Favorites|Избранное
Settings|Настройки
About|О программе
Workspace|Разделы
App|Приложение
Window controls|Управление окном
Minimize|Свернуть
Maximize|Развернуть
Restore window|Восстановить окно
Close window|Закрыть окно
Community skins|Камуфляжи сообщества
Refresh|Обновить
Grid view|Плитки
List view|Список
Search skins|Поиск камуфляжей
Search skin names, tags…|Название или тег…
Sort|Сортировка
Most downloaded|По загрузкам
Newest|Сначала новые
Most liked|По отметкам «Нравится»
Most discussed|По комментариям
Experimental|Экспериментально
Style filters use titles and captions, so they may miss some skins.|Фильтры используют названия и описания. Некоторые камуфляжи могут быть пропущены или распознаны неверно.
Camouflage style|Стиль камуфляжа
All styles|Все стили
Hide anime|Скрыть аниме
Historical first|Исторические сначала
Historical only|Только исторические
Anime only|Только аниме
Based on titles, tags and descriptions. Unclear skins stay unclassified.|По названию, тегам и описанию. Неясные камуфляжи остаются без категории.
No matches in the skins checked so far. Load more or change the filters.|Пока нет совпадений. Загрузите ещё или измените фильтры.
PBR only|Только PBR
Load more|Показать ещё
Loading…|Загрузка…
Hangar|Ангар
Vehicle filter|Фильтр техники
Connecting…|Подключение…
Game connected|Игра подключена
Connected · no vehicle ID|Игра подключена, ID техники нет
War Thunder is sending flight data but no vehicle ID. Pick your vehicle manually for now.|War Thunder передаёт данные полёта, но не ID техники. Пока выберите технику вручную.
Game not connected|Игра не подключена
Cockpit template|Шаблон кабины
Export the stock cockpit colour DDS to UserSkins|Экспорт исходной текстуры кабины DDS в UserSkins
Exporting cockpit…|Экспорт кабины…
Cockpit template created|Шаблон кабины создан
Could not export cockpit|Не удалось экспортировать кабину
Choose vehicle|Выбрать технику
Use hangar|Машина из ангара
All vehicles|Вся техника
Pin vehicle|Закрепить машину
Pinned & recent|Закреплённые и недавние
Installed skins|Установленные камуфляжи
Open UserSkins|Открыть UserSkins
Rescan|Обновить список
Select all|Выбрать все
Remove selected|Удалить выбранные
Skins you saved while browsing WT Live.|Камуфляжи, сохранённые из WT Live.
Install skins to|Устанавливать скины в
Downloads, imports and installed skins use this game folder.|Загрузки, импорт и установленные скины используют эту папку игры.
Live game|Основная версия
Dev Server|Тестовый сервер
Downloading to Dev Server|Загрузка для тестового сервера
Downloading to Live game|Загрузка для основной версии
Installing to Dev Server|Установка на тестовый сервер
Installing to Live game|Установка в основную версию
Could not change installation target|Не удалось изменить папку установки
Live and Dev skins|Камуфляжи Live и Dev
Checking for a Dev installation.|Поиск тестового клиента Dev.
Check folders|Проверить папки
Also install in the other build|Также устанавливать в другой клиент
Copy new downloads and imports to both builds. Existing folders are never overwritten.|Копировать загрузки и импорт в оба клиента. Существующие папки не перезаписываются.
Copy installed skins|Копирование установленных камуфляжей
Copy skin folders without moving them. Folders with the same name are skipped.|Копировать папки, не перемещая их. Папки с тем же именем пропускаются.
Live to Dev|Из Live в Dev
Dev to Live|Из Dev в Live
Dev Server not detected. Select Dev Server under Install skins to, then choose its game folder.|Клиент Dev не найден. Выберите Dev как цель установки и укажите папку игры.
Dev Server detected. Choose the Live game folder to use both builds.|Клиент Dev найден. Укажите папку Live для работы с обоими клиентами.
Dev Server and Live game detected.|Клиенты Dev и Live найдены.
Copied|Скопировано
Skipped|Пропущено
Copying from Live to Dev…|Копирование из Live в Dev…
Copying from Dev to Live…|Копирование из Dev в Live…
Loose configurations skipped|Отдельные конфигурации пропущены
Other build: some skins were not copied|Некоторые камуфляжи не скопированы в другой клиент
Some skins could not be copied|Не удалось скопировать некоторые камуфляжи
Could not copy skins|Не удалось скопировать камуфляжи
Could not save mirroring setting|Не удалось сохранить настройку копирования
Could not check game folders|Не удалось проверить папки игры
Game folders|Папки игры
No game folder selected.|Папка игры не выбрана.
Find automatically|Найти автоматически
Choose folder|Выбрать папку
Open folder|Открыть папку
Sound|Звук
Download sounds|Звуки загрузки
Play a sound when a download starts, finishes, or fails.|Звуки начала, завершения и ошибки загрузки.
Preview sounds|Прослушать звуки
Start|Начало
Complete|Завершение
Failed|Ошибка
Language|Язык
App language|Язык приложения
Troubleshooting|Диагностика
Check connections|Проверить подключение
Refresh vehicle catalog|Обновить каталог техники
Session log|Журнал сеанса
Install target|Целевая версия игры
Copy selected to Live|Копировать выбранное в основную версию
Copy selected to Dev|Копировать выбранное на Dev Server
Both Live and Dev game folders must be detected.|Нужны папки основной версии и Dev Server.
Select camouflage folders to copy.|Выберите папки камуфляжей для копирования.
Existing camouflage folders will not be overwritten.|Существующие папки камуфляжей не будут перезаписаны.
Version 4.0.10|Версия 4.0.10
A desktop manager for War Thunder community camouflages.|Приложение для установки камуфляжей War Thunder.
WT Skin Studio is an independent project. War Thunder and WT Live are operated by Gaijin Entertainment.|WT Skin Studio — независимый проект. War Thunder и WT Live принадлежат Gaijin Entertainment.
Starting the app…|Запуск приложения…
Import a skin|Импорт камуфляжа
Import folder|Импорт папки
or drop a folder|или перетащите папку
Close|Закрыть
Search vehicles|Поиск техники
Search by vehicle name or ID|Название или ID техники
Filter by nation|Фильтр по стране
All nations|Все страны
All types|Все типы
Aircraft|Самолёты
Helicopters|Вертолёты
Ground|Наземная техника
Naval|Флот
USA|США
Germany|Германия
USSR|СССР
Great Britain|Великобритания
Japan|Япония
China|Китай
Italy|Италия
France|Франция
Sweden|Швеция
Israel|Израиль
Sort vehicles|Сортировка техники
Best match|По соответствию
BR · Low to high|БР по возрастанию
BR · High to low|БР по убыванию
Most skins|По числу камуфляжей
Name · A–Z|По названию
Filter by Realistic Battles rating|Фильтр по БР в РБ
Any RB rating|Любой БР в РБ
Has skins|Есть камуфляжи
Remove all installed skins?|Удалить все установленные камуфляжи?
Cancel|Отмена
Remove all|Удалить все
Skin image preview|Просмотр изображения
Close image|Закрыть изображение
Choose your War Thunder installation in Settings|Укажите папку War Thunder в настройках
Choose your War Thunder folder first.|Сначала укажите папку War Thunder.
Choose your War Thunder folder in Settings.|Укажите папку War Thunder в настройках.
Choose your vehicle from the catalog.|Выберите технику из каталога.
Select a vehicle in War Thunder or choose one here.|Выберите технику в War Thunder или здесь.
Choose a vehicle to see its skins.|Выберите технику, чтобы посмотреть камуфляжи.
Browse WT Live without a vehicle filter.|Камуфляжи WT Live для всей техники.
Unknown nation|Неизвестная страна
Vehicle unknown|Не удалось определить технику
Pinned|Закреплённые
Recent|Недавние
Results|Результаты
Loading vehicle catalog…|Загрузка каталога техники…
WT Live catalog unavailable. Saved vehicles are still shown.|Каталог WT Live недоступен. Сохранённая техника показана ниже.
Retry catalog|Повторить
No vehicles found.|Техника не найдена.
Search by name or use the filters to find a vehicle.|Введите название или воспользуйтесь фильтрами.
Show more vehicles|Показать ещё
Choose the vehicle from the catalog or refresh the hangar.|Выберите технику из каталога или обновите ангар.
War Thunder hasn’t reported a vehicle. Choose one from the Hangar panel.|Выберите технику в разделе «Ангар».
Choose a vehicle or select All vehicles to browse WT Live.|Выберите машину или нажмите «Вся техника», чтобы открыть каталог WT Live.
Loading more skins|Загрузка следующей страницы
Loading skins|Загрузка камуфляжей
No preview|Нет изображения
WT Live camouflages|Камуфляжи WT Live
No PBR skins in this page. Load more or clear the filter.|На этой странице нет PBR-камуфляжей. Загрузите ещё или сбросьте фильтр.
No skins match the current filters.|Подходящие камуфляжи не найдены.
Star a skin to save it here.|Нажмите звезду рядом с камуфляжем, чтобы сохранить его.
Saved WT Live post|Сохранённая публикация WT Live
Open post|Открыть публикацию
Remove|Удалить
Image unavailable.|Изображение недоступно.
Previous image|Предыдущее изображение
Next image|Следующее изображение
Re-download skin|Скачать заново
Download & install|Скачать и установить
Download and install|Скачать и установить
Re-download and install|Скачать и установить заново
Delete installed copy|Удалить установленную копию
Save favorite|В избранное
Add favorite|В избранное
Remove favorite|Убрать из избранного
Open on WT Live|Открыть в WT Live
Open WT Live post|Открыть публикацию WT Live
No skins installed. Choose one from WT Live or import an unpacked skin folder.|Камуфляжей пока нет. Выберите камуфляж из WT Live или импортируйте распакованную папку.
Skin removed|Камуфляж удалён
Importing skin|Импорт камуфляжа
Checking folder…|Проверка папки…
Skin installed|Камуфляж установлен
Connecting to WT Live|Подключение к WT Live
Downloading|Загрузка
Installing|Установка
Download cancelled|Загрузка отменена
No skin was installed.|Камуфляж не установлен.
Download or install failed|Ошибка загрузки или установки
Running checks…|Проверка подключения…
Catalog refreshed|Каталог обновлён
Game folder required|Нужна папка игры
Choose the War Thunder installation first.|Сначала укажите папку War Thunder.
Choose the unpacked skin folder|Выберите папку распакованного камуфляжа
Choose the War Thunder installation|Выберите папку War Thunder
Unpack the ZIP first, then import the folder.|Распакуйте ZIP-архив и импортируйте папку.
This permanently deletes your only installed skin.|Единственный установленный камуфляж будет удалён навсегда.`
    .split('\n').map(line => line.split('|') as [string, string])
);
const dynamic: [RegExp, string][] = [
  [/^(\d+) selected$/, 'Выбрано: $1'],
  [/^(\d+) shown · (.+)$/, 'Показано: $1 · $2'],
  [/^([\d.,\s]+) skins?$/, 'Камуфляжей: $1'],
  [/^([\d.,\s]+) vehicles?$/, 'Машин: $1'],
  [/^(\d+) more$/, 'Ещё $1'],
  [/^(\d+) skins removed$/, 'Удалено камуфляжей: $1'],
  [/^This permanently deletes all (\d+) installed skins\.$/, 'Все установленные камуфляжи ($1) будут удалены навсегда.'],
];

export function tr(value: string) {
  if (language === 'en') return value;
  const exact = translations.get(value);
  if (exact) return exact;
  for (const [pattern, translation] of dynamic) {
    if (pattern.test(value)) return value.replace(pattern, translation);
  }
  return value;
}

export function localizeMarkup() {
  document.documentElement.lang = language;
  if (language === 'en') return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const value = node.textContent ?? '';
    if (value.trim()) node.textContent = value.replace(value.trim(), tr(value.trim()));
  }
  for (const element of document.querySelectorAll('[title],[aria-label],[placeholder]')) {
    for (const attribute of ['title','aria-label','placeholder']) {
      const value = element.getAttribute(attribute);
      if (value) element.setAttribute(attribute, tr(value));
    }
  }
}
