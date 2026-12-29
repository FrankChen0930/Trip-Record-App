export const operationLabels: Record<string,string> = {
 update_flight:'更新航班',update_lodging:'更新住宿',assign_owner:'指定負責旅伴',claim_owner:'認領分工',set_planner:'標記主要規劃者',set_booking_status:'更新預訂狀態',add_itinerary_item:'新增行程',update_itinerary_item:'更新行程',undo_operation:'撤銷可復原修改',
 get_shared_summary:'讀取本趟共享航班、住宿與分工',propose_shared_update:'更新既有共享項目提案（本人確認後寫入）',
 list_trips:'查詢旅程',get_itinerary:'查詢行程',list_candidates:'查詢候選',get_vote_summary:'查詢投票摘要',list_drafts:'查詢草案',
 list_activity:'查詢本人操作',add_candidates:'新增候選',create_plan_draft:'建立未啟用草案',undo_action:'撤銷提案',
 create_trip:'建立旅程',add_flight:'新增航班',add_lodging:'新增住宿',add_expense:'新增費用（需確認）',
};
export const modeLabels = {trips:'僅指定旅程',created:'我建立的現有與未來旅程',accessible:'我可存取的現有與未來旅程'};
export type GrantMode = keyof typeof modeLabels;
