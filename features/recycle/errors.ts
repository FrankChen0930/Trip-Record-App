export function recycleErrorMessage(error:{message:string}) {
 const message=error.message;
 if(message.includes('CONFLICT')) return '資料已更新，請重新整理後再試。';
 if(message.includes('REFERENCED')) return '這筆資料仍被行程、票券或足跡引用，請保留原資料。';
 if(message.includes('PAYMENT')) return '這筆資料已有付款連結或結清紀錄，無法移至回收桶。';
 if(message.includes('PARENT_DELETED')) return '請先復原引用的候選，再復原行程。';
 if(message.includes('EXPIRED')) return '資料已超過 30 天復原期限，或已經復原。';
 if(message.includes('DISABLED')) return '回收桶功能尚未開放。';
 return '操作失敗，請確認目前權限、旅程狀態與資料引用。';
}
