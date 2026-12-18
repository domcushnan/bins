global.fetch=async input=>{
 const u=new URL(input)
 if(u.hostname==='api.postcodes.io')return Response.json({status:200,result:{codes:{admin_district:'E06000008'},admin_district:'Blackburn with Darwen',postcode:'BB1 8NW'}})
 if(u.hostname!=='blackburn.gov.uk')throw Error('unexpected host')
 if(u.pathname.endsWith('/find'))return new Response('<select name="uprn"><option value="123">'+(process.env.GONE?'Other':'Example')+'</option></select>')
 if(u.pathname.endsWith('/view/123')){
  console.log("view requested")
  return new Response('<ul class="waste-collection"><li class="waste-collection__day"><time datetime="2099-01-0'+(process.env.MOVE?'2':'1')+'"></time><span class="waste-collection__day--type">General waste</span><span class="waste-collection__day--colour">burgundy</span></li></ul>')
 }
 throw Error("Unexpected request")
}
