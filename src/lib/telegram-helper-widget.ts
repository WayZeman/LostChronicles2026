/** HTML віджета помічника. Код фіксований у повідомленні, стан міняє лише бот. */

export function helperWidgetHtml(): string {
  return `<style>
h3{margin:0 0 4px}
.hint{color:var(--tg-theme-hint-color);margin:0 0 8px}
.num{font-size:28px;font-weight:700;margin:4px 0}
.step{display:flex;gap:6px}
.step button{flex:1}
</style>
<h3 id="title">Lost Chronicles</h3>
<p id="lead" class="hint"></p>
<div id="app"></div>
<script>
var W=window.TelegramWidget;
var app=document.getElementById("app");
var title=document.getElementById("title");
var lead=document.getElementById("lead");
var TOPICS={
relic:["Релікти","Релікт — валюта сервера. 4 діамантової руди обмінюються на 1 релікт. Після схвалення заявки релікти кладуть у банківську комірку."],
bank:["Банківська комірка","Схвалені релікти лежать у банківській комірці на сервері. Заберіть їх у банку після повідомлення, що заявку схвалено."],
dep:["Рахунок","/dep 55 і /dep all кладуть діаманти. /dep relict 55 і /dep relict all кладуть релікти. /wd 10 знімає діаманти, /wd relict 10 — релікти. Так само можна писати diamond замість числа без типу."],
pass:["Батл-пас","Щоденні завдання оновлюються о 21:00 за Києвом."],
join:["Як зайти","Java: play.lost-chronicles.co.ua. Якщо сервер пише, що вас немає у вайтлисті, заповніть анкету на сайті."],
map:["Карта і вікі","Карта, вікі, новини та підтримка є в розділі «Сайт сервера»."]
};
function words(n,a,b,c){var x=n%10,y=n%100;if(x===1&&y!==11)return n+" "+a;if(x>=2&&x<=4&&(y<12||y>14))return n+" "+b;return n+" "+c;}
function read(){try{return JSON.parse(W.chatData||"")||{v:"home"};}catch(e){return{v:"home"};}}
function ask(code){W.request(code).then(function(a){if(a&&a.result)draw(JSON.parse(a.result));},function(){});}
function button(label,code){var b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=function(){ask(code);};return b;}
function openButton(label,url,telegram){var b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=function(){(telegram?W.openTelegramLink:W.openLink)(url);};return b;}
function para(node){var p=document.createElement("p");p.appendChild(node);app.appendChild(p);}
function draw(s){
s=s||read();
app.textContent="";
if(s.v==="site"){
title.textContent="Сайт сервера";
lead.textContent="Посилання відкриються після натискання.";
para(openButton("Сайт","https://lost-chronicles.co.ua"));
para(openButton("Карта","https://lost-chronicles.co.ua/map"));
para(openButton("Вікі","https://lost-chronicles.co.ua/wiki"));
para(openButton("Новини","https://lost-chronicles.co.ua/news"));
para(openButton("Як зайти","https://lost-chronicles.co.ua/play"));
para(openButton("Підтримка","https://lost-chronicles.co.ua/support"));
para(openButton("Чат сервера","https://t.me/lostchronicles23",true));
para(button("Назад","h"));
return;
}
if(s.v==="info"){
title.textContent="Корисна інформація";
lead.textContent="Оберіть фішку сервера.";
para(button("Релікти","t:relic"));
para(button("Банківська комірка","t:bank"));
para(button("Діаманти","t:dep"));
para(button("Батл-пас","t:pass"));
para(button("Як зайти","t:join"));
para(button("Карта і вікі","t:map"));
para(button("Назад","h"));
return;
}
if(s.v==="topic"){
var topic=TOPICS[s.id]||["Довідка","Цього розділу ще немає."];
title.textContent=topic[0];
lead.textContent=topic[1];
para(button("Назад","i"));
return;
}
if(s.v==="ex"){
var ore=Math.max(0,Number(s.o)||0);
var relics=Math.floor(ore/4);
var rest=ore%4;
title.textContent="Обмінник";
lead.textContent="4 діамантової руди = 1 релікт. Кількість можна написати в чат.";
var num=document.createElement("p");
num.className="num";
num.textContent=words(ore,"руда","руди","руд");
app.appendChild(num);
var out=document.createElement("p");
out.textContent=words(relics,"релікт","релікти","реліктів");
app.appendChild(out);
if(rest){var left=document.createElement("p");left.className="hint";left.textContent="Залишок "+words(rest,"руда","руди","руд")+" не обмінюється.";app.appendChild(left);}
var row=document.createElement("p");
row.className="step";
row.appendChild(button("−4","M"));
row.appendChild(button("−1","m"));
row.appendChild(button("+1","p"));
row.appendChild(button("+4","P"));
app.appendChild(row);
var notes={sent:"Заявку надіслано. Очікуйте підтвердження.",wait:"Заявку збережено. Адміністратор отримає її, коли відкриє бота.",ok:"Заявку схвалено. Ваші релікти лежать у банківській комірці.",no:"Заявку відхилено.",err:"Не вдалося надіслати заявку. Спробуйте ще раз."};
if(s.st&&notes[s.st]){var note=document.createElement("p");note.textContent=notes[s.st];app.appendChild(note);}
if(relics>=1&&s.st!=="sent"&&s.st!=="ok")para(button("Відправити заявку на обмін","go"));
else if(relics<1){var need=document.createElement("p");need.className="hint";need.textContent="Щоб обміняти, потрібно щонайменше 4 руди.";app.appendChild(need);}
para(button("Назад","h"));
return;
}
title.textContent="Lost Chronicles";
lead.textContent="Помічник сервера";
para(button("Сайт сервера","s"));
para(button("Корисна інформація","i"));
para(button("Обмінник","e"));
}
W.onEvent("chatDataChanged",function(){draw();});
draw();
W.ready();
</script>`;
}
