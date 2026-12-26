// Wire only single-line fields to their existing action, including its validation.
function submitOnEnter(input,button){
 input.addEventListener('keydown',event=>{
  if(event.key!=='Enter'||event.defaultPrevented||event.isComposing||event.keyCode===229||
     event.shiftKey||event.altKey||event.ctrlKey||event.metaKey)return;
  event.preventDefault();
  event.stopPropagation();
  if(!event.repeat&&!button.disabled)button.click();
 });
}
function nameToggle(control,label){
 control.toggleEl?.setAttribute('aria-label',label);
 return control;
}
function tabNavigation(buttons){
 buttons.forEach((button,index)=>button.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey)return;
  let next;
  switch(event.key){
   case 'Home':next=0;break;
   case 'End':next=buttons.length-1;break;
   case 'ArrowLeft':
   case 'ArrowRight':{
    const rtl=button.ownerDocument.defaultView.getComputedStyle(button).direction==='rtl';
    const delta=(event.key==='ArrowRight')!==rtl?1:-1;
    next=(index+buttons.length+delta)%buttons.length;
    break;
   }
   default:return;
  }
  event.preventDefault();event.stopPropagation();
  buttons[next].click();buttons[next].focus();
 }));
}
module.exports={submitOnEnter,nameToggle,tabNavigation};
