import type { ReactNode } from 'react';
import {
  ArrowLeft, ArrowRight, Award, BadgeCheck, Castle, Check, CheckCircle2, Clock, CloudOff, Compass,
  Flag, Hourglass, Lightbulb, List, Lock, Map, MapPin, Megaphone, Navigation, QrCode, ScanLine,
  Trophy, UserRound, Users, ZoomIn,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Reading, ZhuyinButton } from '../../components/ui/Reading';
import './manual.css';

type Callout = [detail: ReactNode, explanation: string];
type Step = { title: string; screen: string; callouts: [Callout, Callout] };

const chapters = [
  { title: '加入與分隊', steps: [
    {
      title: '找到老師的房間', screen: '加入遊戲', callouts: [
        [<strong><QrCode/>掃描房間 QR Code</strong>, '點「掃描房間 QR Code」，允許使用相機，把投影幕上的圖碼對準掃描框。圖碼存在相簿時，選「選擇 QR Code 圖片」。'],
        [<>房間代碼 <samp>＿ ＿ ＿ ＿ ＿ ＿</samp></>, '也可以直接輸入老師公布的 6 碼房間代碼。這是加入遊戲用的房碼，不是關卡現場的驗證碼。'],
      ],
    },
    {
      title: '取一個認得出的暱稱', screen: '加入遊戲', callouts: [
        [<><UserRound/>冒險暱稱 <samp>小樹</samp></>, '輸入老師和隊友認得的暱稱。若同名的是別人，點「換個暱稱加入」，不要接續別人的進度。'],
        [<strong>進入大廳<ArrowRight/></strong>, '點「進入大廳」。如果顯示的劇本不是這一場，點「換房間」重新輸入。已經玩過這場？請看最後一節的接續方式。'],
      ],
    },
    {
      title: '和隊友選同一隊', screen: '選擇小隊', callouts: [
        [<><strong><Check/>微風小隊</strong><span>星辰小隊</span></>, '團隊賽若出現隊名，先和隊友說好，再點同一隊。若可自訂隊名，請一人建立，其他人選剛建立的小隊。'],
        [<strong><Users/>進入大廳</strong>, '選好後再點「進入大廳」。全隊共用進度和分數。個人賽或由主持人分隊的場次，不必自己選隊。'],
      ],
    },
    {
      title: '在大廳確認名單', screen: '等待主持人開始', callouts: [
        [<><Users/>玩家名單<span>微風小隊：小樹、小河</span></>, '展開「玩家名單」，確認暱稱和隊友。若分錯隊，請先告訴主持人。需要注音時，可隨時打開「注音」。'],
        [<><Clock/>共 4 關<span>限時 45:00</span></>, '看清關卡數、限時和計分規則，等主持人開始。開賽後會自動進入遊戲，不必重複加入。'],
      ],
    },
  ] },
  { title: '選關與抵達', steps: [
    {
      title: '看懂地圖和時間', screen: '選關地圖', callouts: [
        [<><Clock/>38:20 <span>120 分</span><Megaphone/>廣播</>, '上方顯示剩餘時間和積分。看到廣播，先讀完主持人的指示。展開地圖上方的「故事開場」和「計分規則」了解任務。'],
        [<><strong><Map/>選關地圖</strong><Compass/>目前關卡</>, '底部點地圖可看全區，點「目前關卡」回到正在解的題目。地圖分區時，用「上一區」「下一區」找其他關卡。'],
      ],
    },
    {
      title: '點地圖上的關卡標記', screen: '自由選關 · 計分規則', callouts: [
        [<span className="manual-route"><BadgeCheck/>1<Flag/>2<Lock/>終</span>, '自由選關可點任一已開放的標記。依序闖關要先過目前這關。鎖頭表示尚未開放，打勾的關卡可以回顧。'],
        [<><Users/>不可分頭<span>全隊挑戰第 2 關</span></>, '團隊賽顯示「不可分頭」時，請和隊友一起完成同一關，再選下一關。若允許分頭，先商量各自負責的地點。'],
      ],
    },
    {
      title: '依地點線索找路', screen: '第 2 關 · 生態池木棧道', callouts: [
        [<><Navigation/>地點線索<span><ZoomIn/>放大</span></>, '先讀「地點線索」，有圖可以點開放大。這時要找的是地點，還不用答題。走路時收起平板，到安全的地方再看。'],
        [<span><Lightbulb/>查看地點提示（扣 5 分）</span>, '找不到路時，點「查看地點提示」，看清是否扣分再確認。到現場後，依畫面指示自行確認、輸入暗號或掃碼。'],
      ],
    },
    {
      title: '自行確認或輸入地點暗號', screen: '抵達現場', callouts: [
        [<strong><MapPin/>我到了，開始解謎</strong>, '若看到「我到了，開始解謎」，先確認真的走到指定地點，再按這個按鈕開題。'],
        [<><samp>地點暗號</samp><strong>送出暗號</strong></>, '若看到輸入欄，找出現場標示的地點暗號，依序填好再點「送出暗號」。暗號只用來確認抵達，不是通關答案。'],
      ],
    },
    {
      title: '掃描現場的關卡圖碼', screen: '關卡驗證', callouts: [
        [<strong><ScanLine/>掃描關卡 QR Code</strong>, '點「掃描關卡 QR Code」，掃描這一關現場的圖碼。掃錯關時先核對關卡名稱，再重新掃描。'],
        [<span>手動輸入驗證碼</span>, '相機無法使用時，點「手動輸入驗證碼」，輸入現場提供的驗證代碼並送出。若仍無法開題，點「請主持人協助解鎖」，在原地等候。'],
      ],
    },
  ] },
  { title: '解題與得分', steps: [
    {
      title: '閱讀題目和附件', screen: '解謎線索', callouts: [
        [<span><ZoomIn/>放大線索圖</span>, '抵達驗證成功後才會出現題目。讀完文字，點圖片放大、播放音訊或開啟附件。看完回到「目前關卡」。'],
        [<><samp>輸入通關答案</samp><strong>提交答案</strong></>, '填答題請依題意輸入文字、數字或符號。若有分格，確認每格都正確，再點「提交答案」。'],
      ],
    },
    {
      title: '分清單選和多選', screen: '選出所有正確答案', callouts: [
        [<><strong><Check/>甲</strong><span>乙</span><strong><Check/>丙</strong></>, '「選一個答案」是單選，點另一項就能改選。「選出所有正確答案」是多選，再點已選項目可以取消。'],
        [<>已選 2 項<strong>提交答案</strong></>, '核對下方的已選數量，再點「提交答案」。多選題要選齊所有正確項目，也不能多選。'],
      ],
    },
    {
      title: '想不出來時開提示', screen: '解題提示', callouts: [
        [<><Hourglass/>提示 2<span>尚需等待 00:20</span></>, '展開「解題提示」。部分提示要等倒數結束才開放，先觀察現場或和隊友討論。'],
        [<>扣 5 分<span>取消</span><strong>確定開啟</strong></>, '點「開啟提示」，確認免費或扣幾分，再選「確定開啟」或「取消」。團隊共用同一則提示，只扣一次。'],
      ],
    },
    {
      title: '答錯重試，答對領章', screen: '目前關卡', callouts: [
        [<><Hourglass/>答案不正確<span>冷卻 10 秒</span></>, '答錯時重新檢查線索。連續答錯達到本場上限後，要等「冷卻」倒數結束才能再提交。'],
        [<><Award/>已獲得徽章<strong>繼續冒險</strong></>, '答對可拿徽章和基礎分。展開「計分明細」看提示扣分與首通獎勵，讀完故事或解答說明，再點「繼續冒險」回地圖。'],
      ],
    },
    {
      title: '從徽章牆回顧與查榜', screen: '徽章收藏牆', callouts: [
        [<><Award/>已收集 3 / 4 枚<span>回顧</span></>, '點底部「徽章牆」看還缺哪一枚。點已取得徽章下方的「回顧」可以重看題目與過關紀錄，不會重複得分。'],
        [<><Trophy/>即時排行榜<span>第 2 名</span></>, '往下看即時排行榜。完賽者優先；未完賽先比徽章數，再比總分。同分時，耗時較短的排前面。'],
      ],
    },
    {
      title: '完成最終關，查看成績', screen: '恭喜完成挑戰！', callouts: [
        [<><Castle/>最終關<span>徽章 4 / 4</span></>, '若有最終關，集滿前面各關的徽章後，回地圖點「終」。通過全部關卡才算完賽。若本場有完賽獎勵，會一併計分。'],
        [<><Trophy/>計分明細與徽章<span>離開房間</span></>, '成績頁可看分數、耗時和名次。展開「計分明細與徽章」核對各關得分與主持人調分。等成績同步後，再點「離開房間」並確認。'],
      ],
    },
  ] },
  { title: '暫停與接續', steps: [
    {
      title: '暫停、時間到或斷線', screen: '遊戲狀態', callouts: [
        [<><Clock/>遊戲已暫停<span>等待主持人繼續</span></>, '暫停時請留在原畫面。時間到就停止作答，若主持人加時會自動繼續。看到「遊戲已結束」才是本場正式結算。'],
        [<><CloudOff/>離線 · 已存本機</>, '看到「已存本機」時，先保留原裝置和頁面，恢復連線後等待同步。暫計分數可能改變；若顯示儲存空間不足或無法同步，請把畫面給主持人看。'],
      ],
    },
    {
      title: '接續原來的進度', screen: '接續遊戲', callouts: [
        [<><CheckCircle2/>找到遊戲紀錄<strong>繼續遊戲</strong></>, '同一台裝置重新掃描房間圖碼。看到「找到遊戲紀錄」時，核對房間和暱稱，點「繼續遊戲」，不要選「重新開始」。'],
        [<><UserRound/>用房碼找回進度<span>小樹</span></>, '換裝置或找不到紀錄時，輸入原房碼，點「用房碼找回進度」，再點自己的名字。請主持人在 5 分鐘內核准，等候時不要離開。選錯可取消申請。'],
      ],
    },
  ] },
] satisfies { title: string; steps: Step[] }[];

function jumpTo(id: string) {
  const heading = document.getElementById(id);
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: 'start' });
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
      <p><Reading>在時間內找到指定地點、解開謎題，集滿徽章。對照平板圖上的編號，看每一步怎麼做。圖中的分數、時間和關卡都是範例，以老師開的場次為準。</Reading></p>
      <nav aria-label="手冊目錄">
        {chapters.map(chapter => <button type="button" className="entry-link" key={chapter.title} onClick={() => jumpTo(chapter.title)}>
          <Reading>{chapter.title}</Reading>
        </button>)}
      </nav>
      {chapters.map(chapter => <section key={chapter.title}>
        <h2 id={chapter.title} tabIndex={-1}><Reading>{chapter.title}</Reading></h2>
        {chapter.steps.map(step => <figure key={step.title}>
          <div className="manual-tablet" role="img" aria-label={`${step.screen}平板標註圖：${step.title}`}>
            <div>{step.screen}</div>
            {step.callouts.map(([detail, explanation], index) => <div className="manual-callout" key={explanation}>
              <b>{index + 1}</b>{detail}
            </div>)}
          </div>
          <figcaption>
            <h3><Reading>{step.title}</Reading></h3>
            <ol>{step.callouts.map(([, explanation]) => <li key={explanation}><Reading>{explanation}</Reading></li>)}</ol>
          </figcaption>
        </figure>)}
      </section>)}
    </article>
  </main>;
}
