import { ArrowLeft, List } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import library from '../../../docs/screenshots/01-library.png';
import editor from '../../../docs/screenshots/02-editor.png';
import assistant from '../../../docs/screenshots/03-assistant.png';
import checklist from '../../../docs/screenshots/04-checklist.png';
import publish from '../../../docs/screenshots/05-publish.png';
import join from '../../../docs/screenshots/06-join.png';
import team from '../../../docs/screenshots/07-team.png';
import lobby from '../../../docs/screenshots/08-lobby.png';
import map from '../../../docs/screenshots/09-map.png';
import route from '../../../docs/screenshots/10-route.png';
import question from '../../../docs/screenshots/11-question.png';
import hint from '../../../docs/screenshots/12-hint.png';
import reward from '../../../docs/screenshots/13-reward.png';
import badges from '../../../docs/screenshots/14-badges.png';
import consoleView from '../../../docs/screenshots/15-console.png';
import projector from '../../../docs/screenshots/16-projector.png';
import results from '../../../docs/screenshots/17-results.png';
import { Reading, ZhuyinButton } from '../../components/ui/Reading';
import './manual.css';

const desktop = { width: 1440, height: 900 };
const mobile = { width: 860, height: 1864 };
const projection = { width: 1920, height: 1080 };

type Callout = [leftPercent: number, topPercent: number, explanation: string];
type Step = {
  title: string;
  src: string;
  size: { width: number; height: number };
  alt: string;
  callouts: [Callout, Callout, ...Callout[]];
  note?: string;
};

const chapters = [
  { title: '老師備課與開房', steps: [
    {
      title: '圖 01｜從劇本庫挑選劇本', src: library, size: desktop,
      alt: '劇本庫中的「百年校史館之謎」和發布按鈕',
      callouts: [
        [19, 51, '先看劇本名稱、關卡數和限時。要改題目，點劇本右下角的「更多操作」，再選「編輯」。'],
        [35, 70, '如果要直接使用這份劇本，點「發布並建立房間」，跳到圖 05 設定分隊。'],
      ],
    },
    {
      title: '圖 02｜編輯題目，對照玩家預覽', src: editor, size: desktop,
      alt: '舊圖書館迴廊的題目編輯區與右側玩家預覽',
      callouts: [
        [32, 22, '在「題目」填寫「說想法」，按「AI 產生題目草稿」。AI 會先出題，再根據想法原文和草稿設計道具。編輯草稿後，可在「道具工坊」重新產生提示詞。'],
        [87, 38, '對照右側「玩家預覽」，確認選對關卡，題目和線索都看得清楚。'],
      ],
      note: '複製工坊內的整段提示詞，貼給生圖 AI。核對成品的線索、數量和位置，再按「上傳道具圖片」加入 A4 列印包。回到劇本庫的 AI 設定可修改題目和道具的生成指令。',
    },
    {
      title: '圖 03｜用 AI 改寫目的地謎語', src: assistant, size: desktop,
      alt: '前往目的地謎語的 AI 輔助示意畫面',
      callouts: [
        [65, 29, '切到「抵達」，在「前往目的地謎語」旁按「AI 改寫」。想讓 AI 自行設計，就留白再按「AI 生成」。'],
        [57, 39.5, '新謎語會直接填入原欄位，不必切到「AI 助手」挑選草稿。確認線索符合現場，也不會直接說出答案。'],
      ],
      note: '建議先設計關卡，再到「劇本」用 AI 依關卡內容撰寫標題和簡介。',
    },
    {
      title: '圖 04｜按檢核表布置場地', src: checklist, size: desktop,
      alt: 'A4 列印包末頁的場地張貼檢核表，每關列有名稱、地點和勾選框',
      callouts: [
        [55, 52, '打開「A4 列印包」的最後一頁，按關卡名稱和地點整理道具。第一站是校門石碑。'],
        [22, 60, '到現場核對每一關的道具，貼好並確認玩家看得到，再勾選左邊的方框。'],
      ],
    },
    {
      title: '圖 05｜設定分隊，建立房間', src: publish, size: desktop,
      alt: '發布視窗已選分組團隊賽，隊名清單預覽了四支小隊',
      callouts: [
        [55, 52, '選「主持人建隊，玩家選隊」時，每行輸入一個隊名。核對下方預覽的隊名和隊數。'],
        [67, 83, '確認能否分頭闖關、本場限時和開賽後能否加入，再點「發布並建立房間」，把加入方式告訴玩家。'],
      ],
    },
  ] },
  { title: '加入與分隊', steps: [
    {
      title: '圖 06｜找到老師的房間，填寫暱稱', src: join, size: desktop,
      alt: '加入遊戲頁右側依序是掃描按鈕、房碼輸入格、冒險暱稱和進入大廳',
      callouts: [
        [60, 33, '點「掃描房間 QR Code」，允許使用相機並對準老師的圖碼。圖碼在相簿時，選「選擇 QR Code 圖片」。也可以輸入老師公布的 6 碼房間代碼。'],
        [73, 55, '填入老師和隊友認得的冒險暱稱，點「進入大廳」。若同名的是別人，選「換個暱稱加入」。已玩過這場請看「暫停與接續」。'],
      ],
    },
    {
      title: '圖 07｜和隊友選同一隊', src: team, size: mobile,
      alt: '小滿已選取星河小隊，下方是進入大廳按鈕',
      callouts: [
        [78, 47, '核對劇本，不對就點「換房間」。和隊友選同一隊，圖中選的是星河小隊。若可自訂隊名，請一人建立，其他人再選。'],
        [69, 54, '選好後點「進入大廳」。全隊共用進度和分數。個人賽或由主持人分隊時，不必自己選隊。'],
      ],
    },
    {
      title: '圖 08｜在大廳確認名單', src: lobby, size: mobile,
      alt: '候場畫面顯示團隊賽規則，展開的玩家名單中已有八人',
      callouts: [
        [70, 51, '看清關卡數、限時和計分規則，等主持人開始。開賽後會自動進入遊戲，不必重複加入。'],
        [53, 62, '展開「玩家名單」，確認暱稱和隊友。分錯隊請先告訴主持人。需要注音時，打開下方的「注音」。'],
      ],
    },
  ] },
  { title: '選關與抵達', steps: [
    {
      title: '圖 09｜在地圖上選關', src: map, size: mobile,
      alt: '立體校園地圖上方有計分規則，下方有校門石碑等關卡地標',
      callouts: [
        [44, 14, '上方顯示剩餘時間和積分。展開「計分規則」和「故事開場」了解任務。自由選關可挑任一開放的關卡，依序闖關則要先過目前這關。'],
        [16, 69.5, '點地圖上的關卡，例如「校門石碑」。鎖頭表示尚未開放，打勾的關卡可以回顧。顯示「不可分頭」時，全隊要一起挑戰同一關。'],
        [61, 96, '底部點「目前關卡」回到正在解的題目，點「選關地圖」看全區。地圖分區時，用「上一區」「下一區」找其他關卡。'],
      ],
    },
    {
      title: '圖 10｜依地點線索找到校門石碑', src: route, size: mobile,
      alt: '開啟注音的地點謎語、查看地點提示和抵達確認按鈕',
      callouts: [
        [36, 38, '先讀「地點線索」，有圖可以點開放大。這時要找的是地點，還不用答題。走路時收起裝置，到安全的地方再看。'],
        [72, 56, '找不到路時，點「查看地點提示」，看清是否扣分再確認。'],
        [76, 64, '真的走到指定地點後，才點「我到了，開始解謎」。若這關要求輸入地點暗號，請找現場標示，填好後點「送出暗號」。'],
      ],
      note: '如果這關要掃碼，點「掃描關卡 QR Code」，掃描現場這一關的圖碼，不是加入房間的圖碼。相機無法使用時，點「手動輸入驗證碼」，輸入現場提供的驗證代碼。仍無法開題時，點「請主持人協助解鎖」，在原地等候。',
    },
  ] },
  { title: '解題與得分', steps: [
    {
      title: '圖 11｜讀題，選出石碑上的校訓', src: question, size: mobile,
      alt: '校門石碑的單選題，題目下方有四個選項',
      callouts: [
        [36, 35.5, '確認抵達後才會出現題目。讀完題目，別忘了觀察現場。若有線索附件，可以放大圖片、播放音訊或開啟附件。'],
        [40, 50.5, '「選一個答案」是單選，點另一項就能改選。「選出所有正確答案」是多選，要選齊也不能多選，再點已選項目可以取消。填答題則依題意輸入文字、數字或符號。'],
      ],
    },
    {
      title: '圖 12｜查看提示，提交答案', src: hint, size: mobile,
      alt: '已選取一個答案，第一則解題提示已開啟，右下方可提交答案',
      callouts: [
        [30, 53, '展開「解題提示」。若有倒數，請等倒數結束。點「開啟提示」，看清扣分再選「確定開啟」或「取消」。隊友共用同一則提示，只扣一次。'],
        [69, 79, '核對已選數量或填答內容，再點「提交答案」。答錯時重新檢查線索。連續答錯達到上限，要等「冷卻」倒數結束才能重試。'],
      ],
    },
    {
      title: '圖 13｜核對得分，領取徽章', src: reward, size: mobile,
      alt: '過關後展開的計分明細、取得的徽章與故事片段',
      callouts: [
        [57, 18, '答對後展開「計分明細」，查看本關基礎分、提示扣分、首通獎勵和總積分。'],
        [71, 48, '確認拿到的徽章，讀完故事片段和解答說明，再點「繼續冒險」回地圖。'],
      ],
    },
    {
      title: '圖 14｜從徽章牆回顧與查榜', src: badges, size: mobile,
      alt: '徽章收藏牆已有兩枚徽章，下方是各隊的即時排行榜',
      callouts: [
        [40, 37.5, '點底部「徽章牆」看還缺哪一枚。點已取得徽章下方的「回顧」可重看題目與過關紀錄，不會重複得分。'],
        [56, 67, '往下看即時排行榜。完賽者優先；未完賽先比徽章數，再比總分。同分時，耗時較短的排前面。'],
      ],
      note: '若有最終關，集滿前面各關的徽章後，回地圖點「終」。通過全部關卡才算完賽。',
    },
  ] },
  { title: '現場控場與結算', steps: [
    {
      title: '圖 15｜主持人查看各隊進度', src: consoleView, size: desktop,
      alt: '主持人控場台左側列出各隊進度，右側顯示松果小隊的即時救援',
      callouts: [
        [13, 69, '主持人從進度表查看各隊卡在哪一關，點隊名選取需要協助的小隊。'],
        [92, 20, '在「即時救援」核對隊名、隊員和關卡，再決定如何協助。玩家送出求助後，請在原地等候。'],
      ],
    },
    {
      title: '圖 16｜留意投影看板的廣播', src: projector, size: projection,
      alt: '投影看板上方是走廊慢走的廣播，中間是排行榜，右側是隊伍進度',
      callouts: [
        [48, 7, '看板最上方會顯示主持人的全場廣播。先讀完安全提醒或任務指示，再繼續闖關。'],
        [58, 31, '從中間的排行榜查看名次，右側可看各關的通關進度。比賽還沒結束，名次仍會變動。'],
      ],
    },
    {
      title: '圖 17｜查看最終成績', src: results, size: mobile,
      alt: '遊戲結束後，星河小隊的最終分數、耗時、徽章數與排行榜',
      callouts: [
        [21, 36, '查看最終分數、遊戲耗時和徽章數，再往下看排行榜。主持人結束遊戲時，還沒闖完所有關卡也會看到成績。'],
        [24, 56, '展開「計分明細與徽章」，核對各關得分、主持人調分和完賽獎勵。等成績同步後，再點「離開房間」並確認。'],
      ],
    },
  ] },
] satisfies { title: string; steps: Step[] }[];

const recoveryTitle = '暫停與接續';
const contents = [...chapters.map(chapter => chapter.title), recoveryTitle];

function jumpTo(id: string) {
  const heading = document.getElementById(id);
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: 'start' });
}

function ManualFigure({ step }: { step: Step }) {
  return <figure className={step.size.height > step.size.width ? 'manual-portrait' : undefined}>
    <figcaption>
      <h3><Reading>{step.title}</Reading></h3>
      <ol>{step.callouts.map(([, , explanation]) => <li key={explanation}><Reading>{explanation}</Reading></li>)}</ol>
      {step.note && <p><Reading>{step.note}</Reading></p>}
    </figcaption>
    <a className="manual-shot" href={step.src} target="_blank" rel="noreferrer" aria-label={`另開原圖：${step.alt}`}>
      <img src={step.src} alt={step.alt} {...step.size} loading="lazy" decoding="async" />
      {step.callouts.map(([left, top, explanation], index) =>
        <span key={explanation} aria-hidden="true" style={{ left: `${left}%`, top: `${top}%` }}>{index + 1}</span>)}
    </a>
  </figure>;
}

export function PlayerManualPage() {
  const navigate = useNavigate();
  const location = useLocation();
  return <main className="atlas-page manual-page">
    <article className="player-manual surface-panel">
      <header>
        <button type="button" className="btn-outline" onClick={() => location.state?.fromEntry ? navigate(-1) : navigate('/', { replace: true })}>
          <ArrowLeft size={18}/><Reading>返回</Reading>
        </button>
        <button type="button" className="entry-link" onClick={() => jumpTo('manual-title')}><List size={18}/><Reading>目錄</Reading></button>
        <ZhuyinButton />
      </header>
      <h1 id="manual-title" tabIndex={-1} className="ornament-title"><Reading>玩家操作手冊</Reading></h1>
      <p><Reading>玩家從「加入與分隊」開始，跟著小滿闖關。對照截圖上的圓圈編號閱讀說明，點圖可另開原圖。圖中的房碼和圖碼只供示範，請使用老師提供的資料。</Reading></p>
      <nav aria-label="手冊目錄">
        {contents.map(title => <button type="button" className="entry-link" key={title} onClick={() => jumpTo(title)}>
          <Reading>{title}</Reading>
        </button>)}
      </nav>
      {chapters.map(chapter => <section key={chapter.title}>
        <h2 id={chapter.title} tabIndex={-1}><Reading>{chapter.title}</Reading></h2>
        {chapter.steps.map(step => <ManualFigure step={step} key={step.src} />)}
      </section>)}
      <section>
        <h2 id={recoveryTitle} tabIndex={-1}><Reading>{recoveryTitle}</Reading></h2>
        <div className="manual-note">
          <h3><Reading>暫停、時間到或斷線</Reading></h3>
          <p><Reading>暫停時請留在原畫面。時間到就停止作答，若主持人加時會自動繼續。看到「遊戲已結束」才是本場正式結算。</Reading></p>
          <p><Reading>離線時若看到「已存本機」，請保留原裝置和頁面，恢復連線後等待同步。暫計分數可能改變。若儲存空間不足或無法同步，請把畫面給主持人看。</Reading></p>
          <h3><Reading>接續原來的進度</Reading></h3>
          <p><Reading>同一台裝置重新掃描房間圖碼。看到「找到遊戲紀錄」時，核對房間和暱稱，點「繼續遊戲」。若誤點「重新開始」，保留原房碼，點「用房碼找回進度」，不用再填暱稱。</Reading></p>
          <p><Reading>換裝置或找不到紀錄時，輸入原房碼，點「用房碼找回進度」，再點自己的名字。請主持人在 5 分鐘內核准，等候時不要離開。選錯可取消申請。</Reading></p>
        </div>
      </section>
    </article>
  </main>;
}
