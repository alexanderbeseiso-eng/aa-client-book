/* A&A purchase agreement → PDF (pdfmake). The template below is the same one used for the Word agreements;
   a tiny shim maps its docx calls onto pdfmake. Loaded on demand from the client screen. */
(function(){
const pt = tw => (tw || 0) / 20;
const AlignmentType = { JUSTIFIED: "justify", CENTER: "center", RIGHT: "right", LEFT: "left" };
const BorderStyle = { NONE: "none", SINGLE: "single" }, ShadingType = { CLEAR: "clear" }, WidthType = { DXA: "dxa" }, TabStopType = { LEFT: "left", RIGHT: "right" };
const PageNumber = { CURRENT: "#", TOTAL_PAGES: "#" };
let AG_LOGO = null;
function TextRun(o) { if (!(this instanceof TextRun)) return new TextRun(o); o = o || {}; const r = { text: o.text == null ? "" : String(o.text) };
  if (o.bold) r.bold = true; if (o.italics) r.italics = true; if (o.color && o.color !== "auto") r.color = "#" + o.color; if (o.size) r.fontSize = o.size / 2;
  if (o.characterSpacing) r.characterSpacing = o.characterSpacing / 20; if (o.underline) r.decoration = "underline"; this.r = r; }
function ImageRun(o) { if (!(this instanceof ImageRun)) return new ImageRun(o); this.img = { image: o.data, width: o.transformation.width * .75, height: o.transformation.height * .75 }; }
const runOf = x => x && x.r ? { ...x.r } : x;
function Paragraph(o) {
  if (!(this instanceof Paragraph)) return new Paragraph(o); o = o || {};
  const kids = o.children || [], sp = o.spacing || {}, ind = o.indent || {};
  const img = kids.find(k => k && k.img);
  let node;
  const runs = kids.filter(k => k && k.r).map(runOf);
  // tabs: signature/footer lines -> underline filler
  runs.forEach(r => { if (r.text === "\t" && r.decoration) { r.text = " ".repeat(46) } else if (r.text.includes("\t") && !ind.hanging) r.text = r.text.replace(/\t/g, "    ") });
  if (img) node = { ...img.img, alignment: o.alignment || "left" };
  else if (ind.hanging) {
    const k = runs.findIndex(r => r.text.includes("\t")); let pre = [], post = runs;
    if (k >= 0) { const [a, ...b] = runs[k].text.split("\t"); pre = [...runs.slice(0, k), { ...runs[k], text: a }]; post = [{ ...runs[k], text: b.join(" ") }, ...runs.slice(k + 1)].filter(r => r.text !== "") }
    node = { columns: [{ width: pt(ind.hanging), text: pre.length ? pre : " " }, { width: "*", text: post.length ? post : " ", alignment: o.alignment || "left" }], columnGap: 0 };
  } else node = { text: runs.length ? runs : " ", alignment: o.alignment || "left" };
  node.margin = [pt((ind.left || 0) - (ind.hanging || 0)), pt(sp.before), 0, pt(sp.after == null ? 0 : sp.after)];
  if (!img) node.lineHeight = sp.line ? Math.max(1, sp.line / 260) : 1.1;
  if (o.border && o.border.bottom) { const c = "#" + (o.border.bottom.color || "000000"); node = { stack: [{ ...node, margin: [node.margin[0], node.margin[1], 0, 2] }, { canvas: [{ type: "line", x1: 0, y1: 0, x2: 468, y2: 0, lineWidth: (o.border.bottom.size || 4) / 8, lineColor: c }], margin: [0, 0, 0, node.margin[3]] }] } }
  if (o.keepNext) node.headlineLevel = 1;
  this.n = node;
}
const nodeOf = x => x && x.n ? x.n : x;
function TableCell(o) { if (!(this instanceof TableCell)) return new TableCell(o); const b = o.borders, none = b && b.top && b.top.style === "none", m = o.margins || {};
  this.c = { stack: (o.children || []).map(nodeOf), border: none ? [false, false, false, false] : [true, true, true, true], margin: [pt(m.left) || 0, pt(m.top) || 0, pt(m.right) || 0, pt(m.bottom) || 0] };
  if (o.shading && o.shading.fill) this.c.fillColor = "#" + o.shading.fill; }
function TableRow(o) { if (!(this instanceof TableRow)) return new TableRow(o); this.row = o.children.map(c => c.c); this.keep = !!o.cantSplit }
function Table(o) { if (!(this instanceof Table)) return new Table(o); this.n = { table: { widths: o.columnWidths.map(pt), body: o.rows.map(r => r.row), dontBreakRows: true }, layout: { hLineColor: () => "#C9C1AC", vLineColor: () => "#C9C1AC", hLineWidth: () => .5, vLineWidth: () => .5, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 } } }
function Header(o) { return o } function Footer(o) { return o }
function Document(o) {
  const sec = o.sections[0], title = o.title || "Watch Purchase Agreement";
  this.def = { info: { title, author: "A&A Time Trading", creator: "A&A Client Book" }, pageSize: "LETTER", pageMargins: [72, 63, 72, 63],
    defaultStyle: { font: "Times", fontSize: 10, color: "#000000" },
    header: () => ({ text: "A&A TIME TRADING", alignment: "right", fontSize: 7, color: "#5A6660", characterSpacing: 4, margin: [72, 30, 72, 0] }),
    footer: (cur, tot) => ({ margin: [72, 18, 72, 0], stack: [{ canvas: [{ type: "line", x1: 0, y1: 0, x2: 468, y2: 0, lineWidth: .5, lineColor: "#C9C1AC" }] }, { columns: [{ text: title.replace(" – ", " — ") + "  ·  Confidential", fontSize: 7.5, color: "#5A6660" }, { text: `Page ${cur} of ${tot}`, alignment: "right", fontSize: 7.5, color: "#5A6660", width: 80 }], margin: [0, 5, 0, 0] }] }),
    content: sec.children.map(nodeOf),
    pageBreakBefore: (cur, following) => cur.headlineLevel === 1 && following.length < 2 };
}
const INK='0F3A2C', MUTED='5A6660', LINE='C9C1AC', SERIF='Georgia', BODY='Georgia';
const SZ=20;
let FILL = null;
const has = (x)=> FILL && Object.prototype.hasOwnProperty.call(FILL, x.replace(/\\/g,''));
const A = (x)=> has(x) ? new TextRun({ text:FILL[x.replace(/\\/g,'')], font:'Georgia', size:19, color:'000000' }) : new TextRun({ text:x, color:'FFFFFF', size:2 });
const t = (s,o={}) => new TextRun({ text:s, font:BODY, size:SZ, ...o });
const b = (s,o={}) => t(s,{bold:true,...o});
const def = (s) => t('“'+s+'”',{bold:true});
const P = (runs,o={}) => new Paragraph({ children:Array.isArray(runs)?runs:[t(runs)], alignment:AlignmentType.JUSTIFIED, spacing:{after:120, line:280}, ...o });
const NONE = {style:BorderStyle.NONE,size:0,color:'FFFFFF'};
const noB = {top:NONE,bottom:NONE,left:NONE,right:NONE};
let secN = 0, subN = 0;
const SEC = (title) => { secN++; subN=0; return new Paragraph({ keepNext:true, spacing:{before:280, after:120}, border:{bottom:{style:BorderStyle.SINGLE,size:4,color:LINE,space:4}}, children:[ t(secN+'.  ',{font:SERIF,bold:true,color:INK,size:21}), t(title.toUpperCase(),{font:SERIF,bold:true,color:INK,size:21,characterSpacing:30}) ] }); };
const SUB = (heading, runs) => { subN++; const r = Array.isArray(runs)?runs:[t(runs)]; return new Paragraph({ alignment:AlignmentType.JUSTIFIED, spacing:{after:120,line:280}, indent:{left:540, hanging:540}, children:[ t(secN+'.'+subN+'\t',{bold:true}), ...(heading?[b(heading+'. ')]:[]), ...r ], tabStops:[{type:TabStopType.LEFT, position:540}] }); };
const ITEM = (letter, runs) => new Paragraph({ alignment:AlignmentType.JUSTIFIED, spacing:{after:80,line:280}, indent:{left:1080, hanging:540}, tabStops:[{type:TabStopType.LEFT, position:1080}], children:[ t('('+letter+')\t'), ...(Array.isArray(runs)?runs:[t(runs)]) ] });
const W = 9360, cb = {style:BorderStyle.SINGLE,size:4,color:LINE};
const box = {top:cb,bottom:cb,left:cb,right:cb};
function grid(rows, cols=[3240,6120]) {
  return new Table({ width:{size:W,type:WidthType.DXA}, columnWidths:cols, rows: rows.map(([label, anchor, hint])=> new TableRow({ cantSplit:true, children:[
    new TableCell({ width:{size:cols[0],type:WidthType.DXA}, borders:box, shading:{type:ShadingType.CLEAR,fill:'F4F0E6',color:'auto'}, margins:{top:70,bottom:70,left:120,right:120}, children:[new Paragraph({children:[t(label,{size:18,bold:true,color:INK})]})] }),
    new TableCell({ width:{size:cols[1],type:WidthType.DXA}, borders:box, margins:{top:70,bottom:70,left:120,right:120}, children:[new Paragraph({children:[ ...(anchor?[A(anchor)]:[]), ...((anchor&&has(anchor))?[]:[t(hint||' ',{size:17,italics:!!hint,color:hint?'8A918C':'000000'})]) ]})] }),
  ]})) });
}
const gap = () => new Paragraph({ spacing:{after:120}, children:[] });
const INIT = (n) => new Paragraph({ alignment:AlignmentType.RIGHT, spacing:{before:40,after:160}, children:[ t('Buyer’s initials  ',{size:16,color:MUTED,italics:true}), A('\\i'+n+'\\'), t('________',{size:18}) ] });

function build(kind){
  const card = kind==='card';
  secN=0;
  const K=[];
  // masthead
  K.push(new Paragraph({ alignment:AlignmentType.CENTER, spacing:{after:80}, children:[ new ImageRun({ type:'png', data: AG_LOGO, transformation:{ width:200, height:68 }, altText:{ title:'A&A Time Trading', description:'A&A Time Trading logo', name:'logo' } }) ] }));
  K.push(new Paragraph({ alignment:AlignmentType.CENTER, spacing:{after:240}, border:{bottom:{style:BorderStyle.SINGLE,size:6,color:INK,space:8}}, children:[ t('Private Timepiece Sourcing  ·  aatimetrading.com  ·  contact@aatimetrading.com',{size:15,color:MUTED}) ] }));
  K.push(new Paragraph({ alignment:AlignmentType.CENTER, spacing:{before:120,after:40}, children:[ t('WATCH PURCHASE AGREEMENT',{font:SERIF,size:32,bold:true,color:INK,characterSpacing:40}) ] }));
  K.push(new Paragraph({ alignment:AlignmentType.CENTER, spacing:{after:240}, children:[ t(card?'and Credit Card Payment Authorization':'and Wire Transfer Payment Terms',{font:SERIF,size:22,italics:true,color:INK}) ] }));
  K.push(new Table({ width:{size:W,type:WidthType.DXA}, columnWidths:[4680,4680], rows:[ new TableRow({ children:[
    new TableCell({ width:{size:4680,type:WidthType.DXA}, borders:noB, children:[ new Paragraph({children:[ t('Agreement No.  ',{size:18,color:MUTED}), A('\\t_agreement_no\\'), ...(has('\\t_agreement_no\\')?[]:[t('____________________',{size:18})]) ]}) ] }),
    new TableCell({ width:{size:4680,type:WidthType.DXA}, borders:noB, children:[ new Paragraph({alignment:AlignmentType.RIGHT, children:[ t('Effective Date  ',{size:18,color:MUTED}), A('\\t_date\\'), ...(has('\\t_date\\')?[]:[t('____________________',{size:18})]) ]}) ] }),
  ]})]}));
  K.push(gap());
  K.push(P([ t('This Watch Purchase Agreement (this '), def('Agreement'), t(') is entered into as of the Effective Date stated above by and between '), b('A&A TIME TRADING'), t(', a California general partnership, with its principal mailing address at 1320 Ynez Place #182077, Coronado, California 92118 ('), def('Seller'), t(' or '), def('A&A'), t('), and the person or entity identified in Section 1 ('), def('Buyer'), t('). Seller and Buyer are each a '), def('Party'), t(' and together the '), def('Parties'), t('.') ]));
  K.push(new Paragraph({ alignment:AlignmentType.CENTER, spacing:{before:120,after:120}, children:[ t('RECITALS',{font:SERIF,bold:true,color:INK,characterSpacing:60,size:19}) ] }));
  K.push(P([ b('A.  '), t('Seller is an independent dealer that sources and sells authentic luxury timepieces.') ]));
  K.push(P([ b('B.  '), t('Buyer wishes to purchase from Seller the timepiece described in Section 2 (the '), def('Watch'), t('), and Seller wishes to sell the Watch to Buyer, on the terms and subject to the conditions set out in this Agreement.') ]));
  K.push(P([ b('NOW, THEREFORE, '), t('in consideration of the mutual promises in this Agreement, and for other good and valuable consideration, the receipt and sufficiency of which are acknowledged, the Parties agree as follows:') ]));

  K.push(SEC('Buyer Information'));
  K.push(SUB(null,'Buyer certifies that the following information is true, complete and current:'));
  K.push(grid([
    ['Full legal name (as on ID)','\\t_buyer_name\\'], ['Email address','\\t_buyer_email\\'], ['Telephone','\\t_buyer_phone\\'],
    ['Billing address','\\t_billing_address\\'], ['Shipping address','\\t_shipping_address\\', card?'Must be the cardholder’s billing address (see Section 4.4)':''],
    ['Purchasing on behalf of a business','\\t_business\\','No / Yes — business legal name and Buyer’s title'],
  ]));
  K.push(gap());

  K.push(SEC('The Watch'));
  K.push(SUB('Description','The Watch is identified as follows. Seller completes this description before Buyer signs.'));
  K.push(grid([
    ['Brand','\\t_brand\\'],['Model','\\t_model\\'],['Reference number','\\t_reference\\'],['Serial number','\\t_serial\\'],
    ['Year of production','\\t_year\\'],['Warranty card date','\\t_card_date\\','If a warranty card is included; otherwise “None”'],
    ['Dial','\\t_dial\\'],['Bezel','\\t_bezel\\'],['Bracelet or strap','\\t_bracelet\\','Type, and number of links fitted and spare'],
    ['Condition','\\t_condition\\','Unworn or pre-owned; all marks, polishing and known service history'],
  ]));
  K.push(gap());
  if(FILL&&FILL['__located']) { K.push(gap()); K.push(SUB('Watch Located', FILL.__located)); }
  K.push(SUB('Included Items',[t('The sale includes only the items marked '), b('“Y”'), t(' below (the '), def('Included Items'), t('). Any item marked “N” or left blank is '), b('not'), t(' part of this sale.')]));
  K.push(grid([
    ['Inner box','\\t_inc_inner\\'],['Outer box','\\t_inc_outer\\'],['Warranty card / papers','\\t_inc_card\\'],['Booklets and manuals','\\t_inc_booklets\\'],
    ['Hang tag(s) and seal','\\t_inc_tags\\'],['Spare links (quantity)','\\t_inc_links\\'],['Original purchase receipt','\\t_inc_receipt\\'],
    ['Service papers','\\t_inc_service\\'],['Third-party certificate of authenticity','\\t_inc_coa\\'],['Other (describe exactly)','\\t_inc_other\\'],
  ],[4680,4680]));
  K.push(INIT(1));

  K.push(SEC('Purchase Price'));
  const pr=[['Watch price','\\t_price\\'],['Third-party authentication (optional, Section 7)','\\t_auth_fee\\'],['Insured shipping','\\t_shipping\\'],['Sales tax (if applicable)','\\t_tax\\']];
  if(card) pr.push(['Credit card surcharge','\\t_surcharge\\','3.5% (3.0% on Visa credit cards) — Section 4.2']);
  pr.push(['TOTAL PURCHASE PRICE (USD)','\\t_total\\']);
  K.push(grid(pr));
  K.push(gap());
  K.push(SUB(null,[t('The total stated above (the '), def('Purchase Price'), t(') is the complete, all-inclusive price for the Watch and the Included Items. No other fee or charge will be added after Buyer signs this Agreement.')]));
  if(FILL&&FILL['__tax']) K.push(SUB('Sales Tax', FILL.__tax));

  K.push(SEC('Payment'));
  if(card){
    K.push(SUB('Method','Buyer shall pay the Purchase Price by credit card through a secure payment link issued by Seller’s card processor. Seller will never request a full card number, expiration date or security code by email, text message or telephone.'));
    K.push(SUB('Surcharge','A surcharge of three and one-half percent (3.5%) applies to payments made by credit card, except that the surcharge on Visa credit cards is three percent (3.0%). No surcharge applies to debit or prepaid cards.'));
    K.push(SUB('Cardholder','The card must be issued in Buyer’s name, or in the name of a business that Buyer is authorized to bind under Section 10. The name on the card must match Buyer’s government-issued identification.'));
    K.push(SUB('Shipping Address','Seller will ship the Watch only to the cardholder’s billing address. Any exception requires Seller’s prior written approval.'));
    K.push(SUB('Commencement','Seller will begin sourcing the Watch only after the payment has been approved and Seller has received and verified the documents required by Section 11.'));
  } else {
    K.push(SUB('Method','Buyer shall pay the Purchase Price by bank wire transfer to Seller’s business account. Seller will provide wire instructions only after Buyer signs this Agreement. Buyer shall include the Agreement No. in the wire reference.'));
    K.push(SUB('Verification of Instructions',[b('Before sending any funds, Buyer shall confirm Seller’s wire instructions by telephone at the number published on aatimetrading.com. '), t('Seller will never change its wire instructions by email or text message. If Buyer receives changed instructions, Buyer shall not send funds and shall contact Seller immediately. Seller is not responsible for funds sent to any account other than one confirmed under this Section.')]));
    K.push(SUB('Bank Fees','Buyer shall pay all fees charged by Buyer’s bank and any intermediary bank. The amount received in Seller’s account must equal the Purchase Price.'));
    K.push(SUB('Commencement', (FILL&&FILL['__commence']) || 'Seller will begin sourcing the Watch only after the full Purchase Price has been received and has cleared in Seller’s account, and Seller has received and verified the documents required by Section 11.'));
  }
  K.push(SUB('Refund if Unavailable','If Seller is unable to secure the Watch described in Section 2, Seller shall refund to Buyer all amounts paid under this Agreement, by the same method Buyer used to pay.'));
  K.push(INIT(2));

  K.push(SEC('Seller’s Representations'));
  K.push(SUB('Authenticity','Seller represents and certifies that the Watch is one hundred percent (100%) authentic and was manufactured by the brand identified in Section 2.'));
  K.push(SUB('No Aftermarket Parts','Seller represents that no component of the Watch, including its case, dial, hands, bezel, crystal, movement, crown, bracelet or clasp, is aftermarket or non-original, except as expressly disclosed in Section 2. If no such disclosure appears in Section 2, there is none.'));
  K.push(SUB('Good Faith','Seller is entering into this Agreement honestly and in good faith.'));

  K.push(SEC('Buyer’s Representations'));
  K.push(SUB(null,'Buyer represents and warrants that:'));
  K.push(ITEM('a','Buyer is entering into this Agreement honestly and in good faith;'));
  K.push(ITEM('b','the information and documents Buyer provides are true, accurate and belong to Buyer;'));
  K.push(ITEM('c','the funds used to pay the Purchase Price were lawfully obtained and belong to Buyer, or to a business Buyer is authorized to bind; and'));
  K.push(ITEM('d','Buyer is not purchasing on behalf of any person or entity that Buyer has not disclosed to Seller in writing.'));
  K.push(INIT(3));

  K.push(SEC('Optional Third-Party Authentication'));
  K.push(SUB('Election', (FILL&&FILL['__election']) || 'Before delivery, Buyer may elect to have the Watch examined by an independent authentication center. If Buyer so elects, the cost is included in the Purchase Price, the Watch ships from the center directly to Buyer with the center’s certificate, and delivery will take approximately three (3) to four (4) additional business days.'));
  if(FILL&&FILL['__authfail']) K.push(SUB('Failed Authentication', FILL.__authfail));
  K.push(SUB('After Delivery','Any authentication, appraisal, inspection or service that Buyer arranges after delivery is at Buyer’s sole cost and does not alter the terms of this sale.'));

  K.push(SEC('Warranties and Disclaimer'));
  K.push(SUB('Manufacturer’s Warranty','The only warranty that applies to the Watch is the original manufacturer’s warranty, if any remains and to the extent the manufacturer honors it. Seller does not control whether, or on what terms, a manufacturer services a watch.'));
  K.push(SUB('Disclaimer',[t('EXCEPT FOR THE EXPRESS REPRESENTATIONS IN SECTION 5, THE WATCH IS SOLD “AS IS” IN THE CONDITION DESCRIBED IN SECTION 2, AND SELLER MAKES NO OTHER WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING ANY IMPLIED WARRANTY OF MERCHANTABILITY OR FITNESS FOR A PARTICULAR PURPOSE, TO THE FULLEST EXTENT PERMITTED BY LAW.',{bold:true,size:18})]));

  K.push(SEC('No Affiliation with Any Brand'));
  K.push(SUB(null,'Seller is an independent dealer. Seller is not affiliated with, authorized by, sponsored by or endorsed by Rolex USA, Rolex SA, Cartier, Panerai, Audemars Piguet, Patek Philippe, Vacheron Constantin, or any other watch manufacturer or brand. All brand and model names are trademarks of their respective owners and are used solely to identify the Watch.'));

  K.push(SEC('Business Purchases'));
  K.push(SUB(null,'If Buyer pays with a business account or business credit card, Buyer represents that Buyer is authorized to make this purchase on the business’s behalf, and shall provide satisfactory proof of that authority, such as a business card together with written authorization from an owner or officer, or a filed document listing Buyer as an owner or officer. Seller may decline or delay the order until such proof is received.'));

  K.push(SEC('Verification Documents'));
  K.push(SUB('Buyer’s Documents','Before Seller begins sourcing, Buyer shall upload:'));
  K.push(ITEM('a',[t('a government-issued photo identification, front and back; '), A('\\att_id\\')]));
  let L='b';
  if(card){ K.push(ITEM('b',[t('a photograph of the front and back of the credit card used, with every digit obscured except the last four (4) digits of a Visa, Mastercard or Discover card, or the last five (5) digits of an American Express card. The cardholder’s name must remain visible. '), b('The security code (CVV) must be obscured at all times. '), A('\\att_card\\')])); L='c'; }
  K.push(ITEM(L,[t('if applicable, the proof of authority required by Section 10. '), A('\\att_business\\')]));
  K.push(SUB('Seller’s Records','Before shipment, Seller will add to the transaction file photographs of the Watch, of the complete set of Included Items, and of the warranty card, if any.'));
  K.push(SUB('Use and Retention','Seller will use these documents solely to verify identity and payment, prevent fraud, and document the sale. Seller will store them securely, restrict access to its partners, and delete them when no longer needed for the sale, warranty or legal purposes. Seller does not store full card numbers or security codes.'));

  K.push(SEC('Shipment and Risk of Loss'));
  K.push(SUB('Shipment','Seller will ship the Watch fully insured, signature required, in discreet packaging, and will provide tracking information by email.'));
  K.push(SUB('Risk of Loss','Risk of loss passes to Buyer upon delivery and signature.'));
  K.push(SUB('Inspection','Buyer is strongly encouraged to record an unedited video of opening the package. Buyer shall report any shipping damage or missing Included Item within forty-eight (48) hours of delivery.'));

  K.push(SEC('All Sales Final'));
  K.push(SUB(null,[b('ALL SALES ARE FINAL. '), t('No returns, exchanges or refunds will be accepted once the Watch has been delivered. A report made under Section 12.3 is not a return.')]));
  K.push(INIT(4));

  if(card){
    K.push(SEC('Payment Authorization and Disputes'));
    K.push(SUB('Authorization','Buyer authorizes Seller to charge the Purchase Price to the card Buyer provides, and certifies that Buyer is the cardholder or an authorized user for the business that owns the card.'));
    K.push(SUB('No Chargeback','Buyer agrees not to dispute, reverse or charge back this payment as unauthorized, not received, or not as described where the Watch was delivered as described in this Agreement. Buyer shall first contact Seller at contact@aatimetrading.com and allow Seller a reasonable opportunity to resolve any concern.'));
    K.push(SUB('Evidence','If Buyer initiates a dispute, Buyer agrees that Seller may provide the card issuer with this Agreement, Buyer’s verification documents, photographs of the Watch and Included Items, and shipping and signature records.'));
    K.push(SUB('Costs','If a dispute is resolved in Seller’s favor, Buyer shall reimburse Seller’s reasonable costs of responding, including dispute fees, to the extent permitted by law. Nothing in this Agreement limits any right Buyer has under applicable law.'));
  } else {
    K.push(SEC('Finality of Wire Payment'));
    K.push(SUB(null,'Buyer acknowledges that wire transfers generally cannot be reversed. Buyer shall not request that any bank recall or reverse the wire once Seller has begun sourcing, except where Seller has failed to deliver the Watch as described in this Agreement. Any refund owed under this Agreement will be paid directly by Seller.'));
  }
  K.push(INIT(5));

  K.push(SEC('Incorporated Policies and Third-Party Terms'));
  K.push(SUB('Seller’s Policies','Buyer acknowledges that Buyer has read and agrees to the following Seller policies, as published on the Effective Date, each of which is incorporated into this Agreement by reference:'));
  K.push(ITEM('a',[t('Terms of Service — '), t('aatimetrading.com/pages/terms-of-service',{color:INK,underline:{}})]));
  K.push(ITEM('b',[t('Refund and Cancellation Policy — '), t('aatimetrading.com/pages/refund-policy',{color:INK,underline:{}})]));
  K.push(ITEM('c',[t('Shipping Policy — '), t('aatimetrading.com/pages/shipping-policy',{color:INK,underline:{}})]));
  K.push(ITEM('d',[t('Privacy Policy — '), t('aatimetrading.com/pages/privacy-policy',{color:INK,underline:{}})]));
  K.push(SUB('Third-Party Terms','Where applicable to Buyer’s order, Buyer also agrees to the terms of: (a) the independent authentication center, if Buyer elects authentication under Section 7; '+(card?'(b) the card payment processor that issues Buyer’s payment link; and (c) ':'and (b) ')+'the shipping carrier, including its insurance and claims terms.'));
  K.push(SUB('Order of Precedence','If any policy or third-party term conflicts with this Agreement, this Agreement controls.'));
  K.push(INIT(6));

  K.push(SEC('General Provisions'));
  K.push(SUB('Governing Law; Venue','This Agreement is governed by the laws of the State of California, without regard to its conflict-of-laws rules. Any action arising from this Agreement shall be brought in the state or federal courts located in San Diego County, California, unless applicable law requires otherwise.'));
  K.push(SUB('Entire Agreement','This Agreement, together with the policies and terms incorporated in Section 15, is the entire agreement between the Parties regarding the Watch and supersedes all prior communications on that subject.'));
  K.push(SUB('Amendment; Waiver','This Agreement may be amended only in a writing signed by both Parties. A failure to enforce any provision is not a waiver of it.'));
  K.push(SUB('Severability','If any provision of this Agreement is held unenforceable, the remaining provisions remain in full force and effect.'));
  K.push(SUB('Notices','Notices under this Agreement shall be given in writing by email: to Seller at contact@aatimetrading.com, and to Buyer at the email address in Section 1.'));
  K.push(SUB('Electronic Signatures; Counterparts','The Parties consent to conduct this transaction electronically. Electronic signatures and copies of this Agreement have the same force as originals, and this Agreement may be signed in counterparts.'));
  K.push(SUB('Headings','Section headings are for convenience only and do not affect interpretation.'));

  K.push(new Paragraph({ keepNext:true, spacing:{before:280,after:200}, alignment:AlignmentType.JUSTIFIED, children:[ b('IN WITNESS WHEREOF, '), t('the Parties have executed this Agreement as of the Effective Date.') ] }));
  const sb = (who, sub, a) => new TableCell({ width:{size:4500,type:WidthType.DXA}, borders:noB, margins:{right:360}, children:[
    new Paragraph({ keepNext:true, children:[ t(who,{font:SERIF,bold:true,color:INK,size:20,characterSpacing:30}) ] }),
    new Paragraph({ keepNext:true, spacing:{after:320}, children:[ t(sub,{size:16,color:MUTED,italics:true}) ] }),
    ...[['By',a[0]],['Name',a[1]],['Title',a[3]],['Date',a[2]]].map(([l,an])=> new Paragraph({ keepNext:true, spacing:{after:260}, tabStops:[{type:TabStopType.RIGHT,position:4300}], children:[ t(l+':  ',{size:17,color:MUTED}), A(an), ...(has(an)?[]:[t('\t',{underline:{color:'7A847E'}})]) ] })),
  ]});
  K.push(new Table({ width:{size:W,type:WidthType.DXA}, columnWidths:[4680,4680], rows:[ new TableRow({ cantSplit:true, children:[
    sb('SELLER','A&A Time Trading, a California general partnership',['\\s2\\','\\n2\\','\\d2\\','\\t_aa_title\\']),
    sb('BUYER','Individually, or on behalf of the business named in Section 1',['\\s1\\','\\n1\\','\\d1\\','\\t_buyer_title\\']),
  ]})]}));

  return new Document({ creator:'A&A Time Trading', title: card?'Watch Purchase Agreement – Credit Card':'Watch Purchase Agreement – Wire Transfer',
    styles:{ default:{ document:{ run:{ font:BODY, size:SZ } } } },
    sections:[{ properties:{ page:{ size:{width:12240,height:15840}, margin:{top:1260,bottom:1260,left:1440,right:1440} } },
      headers:{ default: new Header({ children:[ new Paragraph({ alignment:AlignmentType.RIGHT, children:[ t('A&A TIME TRADING',{font:SERIF,size:14,color:MUTED,characterSpacing:80}) ] }) ] }) },
      footers:{ default: new Footer({ children:[ new Paragraph({ border:{top:{style:BorderStyle.SINGLE,size:4,color:LINE,space:6}}, tabStops:[{type:TabStopType.RIGHT,position:9360}], children:[
        t('Watch Purchase Agreement — '+(card?'Credit Card':'Wire Transfer')+'  ·  Confidential',{size:15,color:MUTED}),
        t('\tPage ',{size:15,color:MUTED}), new TextRun({children:[PageNumber.CURRENT],size:15,color:MUTED,font:BODY}), t(' of ',{size:15,color:MUTED}), new TextRun({children:[PageNumber.TOTAL_PAGES],size:15,color:MUTED,font:BODY}) ] }) ] }) },
      children:K }] });
}

async function logoData() { if (AG_LOGO) return AG_LOGO; const b = await (await fetch("img/logo-green.png")).blob(); AG_LOGO = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b) }); return AG_LOGO }
window.AA_AGREEMENT = async function (fill, kind) {
  await logoData(); FILL = fill;
  const doc = build(kind === "card" ? "card" : "wire");
  const fonts = { Times: { normal: "Times-Roman", bold: "Times-Bold", italics: "Times-Italic", bolditalics: "Times-BoldItalic" } };
  return new Promise((res, rej) => { try { pdfMake.createPdf(doc.def, null, fonts).getBlob(res) } catch (e) { rej(e) } });
};
})();
