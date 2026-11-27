const {settlementJoinSql,settledPaymentPosition}=require('../services/bookingBalanceSettlementService');
test('settlement lookup only accepts valid explicitly confirmed JSON matching the current booking date',()=>{
 const q=settlementJoinSql('b');expect(q).toContain("a.Action='OwnerConfirmedHistoricalSettlement'");expect(q).toContain("='HistoricalNoLedger'");expect(q).toContain("CASE WHEN ISJSON(a.NewValue)=1 THEN a.NewValue ELSE N'{}' END");expect(q).toContain('COALESCE(b.BookingDate,b.CreatedAt)');expect(q).toContain('ORDER BY a.AuditID DESC');
});
test('without settlement actual payment position is unchanged',()=>expect(settledPaymentPosition({AmountPaidToDate:30},40)).toMatchObject({customerPaid:30,masterPaid:40,customerUsed:false,masterUsed:false}));
test('invalid or negative approvals do not create paid amounts',()=>expect(settledPaymentPosition({AmountPaidToDate:0,CustomerSettledAmount:-10,MasterSettledAmount:'invalid'},0)).toMatchObject({customerPaid:0,masterPaid:0}));
