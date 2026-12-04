import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import { QuizSchema } from '../shared/quizSchema.js';

const app=express(); app.use(cors()); app.use(express.json({limit:'1mb'}));
// Diagnostic request logging: never log request bodies, API keys, or teacher details.
app.use((req,res,next)=>{
  if(req.path.startsWith('/api/')) {
    const started=Date.now();
    console.log(`[API] ${req.method} ${req.path} received`);
    res.on('finish',()=>console.log(`[API] ${req.method} ${req.path} -> ${res.statusCode} (${Date.now()-started}ms)`));
  }
  next();
});
const port=Number(process.env.PORT||5001);
const DEFAULT_TEACHER_EMAIL='p.prithvikrishna@gmail.com';
const openai=process.env.OPENAI_API_KEY ? new OpenAI({apiKey:process.env.OPENAI_API_KEY}) : null;
app.get('/api/health',(_req,res)=>res.json({ok:true,aiConfigured:Boolean(openai),googleConfigured:Boolean(process.env.GOOGLE_APPS_SCRIPT_URL)}));
app.post('/api/generate-quiz',async(req,res)=>{
  try {
    if(!openai) return res.status(503).json({error:'OpenAI API is not configured. Add OPENAI_API_KEY to your local .env file. The UI can still be explored in clearly labelled demo mode.'});
    const p=req.body;
    const count=Math.max(1,Math.min(30,Number(p.questionCount)||10));
    const concepts=Array.isArray(p.subtopics)?p.subtopics.filter(Boolean):[];
    const lessonEvidence=[...concepts, p.lessonNotes||''].filter(Boolean).join('\n');
    if(!p.grade||!p.subject||!p.chapter) return res.status(400).json({error:'Please provide the CBSE class, subject, and exact NCERT/CBSE chapter or lesson title.'});
    if(!lessonEvidence.trim()) return res.status(200).json({clarificationNeeded:'What exact subtopics, examples, definitions, activities or textbook sections did you cover in this class? Please list only what was actually taught.'});
    const prompt=`You are creating a CBSE/NCERT-aligned formative assessment from ONE specific class session. Treat the teacher's information as strict constraints, not suggestions. Do not claim to know the exact CBSE textbook edition or chapter contents unless supported by the teacher's supplied lesson evidence.\n\nCLASS CONTEXT\nGrade: ${p.grade}\nSubject: ${p.subject}\nExact chapter/topic: ${p.chapter}\nConcepts/subtopics explicitly reported as taught: ${concepts.join('; ')||'Not separately listed'}\nTeacher's lesson description and notes: ${p.lessonNotes||'No additional notes'}\nRequested emphasis: ${p.emphasis||'Balanced coverage'}\nDifficulty: ${p.difficulty||'Mixed'}\nQuestion format: ${p.format||'Multiple choice'}\nNumber of questions: exactly ${count}\n\nNON-NEGOTIABLE CONTENT RULES\n1. Every question MUST assess the selected subject (${p.subject}) and the specified chapter/topic (${p.chapter}). Never substitute another subject. In particular, do not default to Mathematics or any other subject.\n2. Assess ONLY concepts explicitly identified in the taught-concepts list or clearly described in the teacher's lesson notes. The chapter title is context, NOT permission to test the whole chapter or textbook.\n3. Do not invent which examples, definitions, events, formulas, case studies, or activities the teacher covered. Do not assume a national/state curriculum or textbook edition.\n4. If the supplied lesson evidence is too vague to support ${count} accurate questions, do not fabricate. Return a JSON object with title, instructions, questions: [] and an additional field clarificationNeeded containing ONE specific, actionable follow-up question. Ask about the exact missing subtopic, example, event/date, formula, diagram or section as appropriate to this subject. Do not ask a generic question. The teacher will answer in the chat and the server will try again with that additional detail.\n5. Use age-appropriate language for the grade. Avoid ambiguous questions, duplicate questions, and trick wording. Match the requested format.\n6. For each generated question, provide 2–4 options, exactly one correctAnswer that exactly matches one option, a concise explanation grounded in the taught material, and difficulty Easy, Medium, or Difficult.\n7. Before returning, audit each question: Is it definitely in the selected subject? Is it supported by the lesson evidence? Could it be answered using untaught material? If uncertain, remove it and ask for clarification instead.\n\nReturn valid JSON only. For a complete quiz use {title, instructions, questions}. If clarification is necessary use {title, instructions, questions: [], clarificationNeeded}.`;
    const response=await openai.chat.completions.create({model:process.env.OPENAI_MODEL||'gpt-4o-mini',response_format:{type:'json_object'},messages:[{role:'system',content:'You are a careful classroom assessment co-pilot. Your highest priority is fidelity to the exact lesson taught, not producing a full quiz at any cost. Never fill missing lesson details with generic textbook knowledge. Never switch the selected subject. If evidence is insufficient, ask a short clarification instead of inventing questions.'},{role:'user',content:prompt}],temperature:0.2});
    const raw=response.choices[0]?.message?.content||'{}';
    const decoded=JSON.parse(raw);
    if(decoded.clarificationNeeded) return res.status(200).json({clarificationNeeded:decoded.clarificationNeeded,questions:[]});
    const parsed=QuizSchema.safeParse(decoded);
    if(!parsed.success) return res.status(502).json({error:'The AI response did not pass quiz validation. Please try generating again.',details:parsed.error.flatten()});
    if(parsed.data.questions.length!==count) return res.status(502).json({error:`The AI returned ${parsed.data.questions.length} questions instead of ${count}. Please regenerate.`});
    res.json({quiz:parsed.data,mode:'openai'});
  } catch(e:any) {
    const status=Number(e?.status)||500;
    const code=String(e?.code||'');
    const rawMessage=String(e?.message||'Quiz generation failed.');
    console.error('OpenAI quiz generation failed:',{status,code,message:rawMessage});
    let message=rawMessage;
    if(status===401) message='OpenAI rejected the API key (401). Check that the key in your .env file is correct, active, and belongs to an API project.';
    else if(status===403) message='OpenAI denied this request (403). Check your API project permissions and billing access.';
    else if(status===404) message='The configured OpenAI model was not found (404). Check OPENAI_MODEL in your .env file; the current default is gpt-4o-mini.';
    else if(status===429) message='OpenAI returned a quota or rate-limit error (429). Check API billing, available credits, and project limits at platform.openai.com.';
    else if(status>=500) message=`OpenAI or the server returned an error (${status}). Please try again in a moment. Details: ${rawMessage}`;
    res.status(status>=400&&status<600?status:500).json({error:message,code:code||undefined,status});
  }
});
app.post('/api/regenerate-question',async(req,res)=>{
  try {
    if(!openai) return res.status(503).json({error:'OpenAI API is not configured.'});
    const {answers, question, index}=req.body;
    const response=await openai.chat.completions.create({model:process.env.OPENAI_MODEL||'gpt-4o-mini',response_format:{type:'json_object'},temperature:0.5,messages:[{role:'system',content:'You are a careful teacher creating one replacement assessment question. Preserve exact subject and lesson scope. Do not introduce any untaught concept. Return one valid question as JSON.'},{role:'user',content:`Create one replacement question number ${Number(index)+1}. Grade: ${answers.grade}. EXACT SUBJECT (must not change): ${answers.subject}. EXACT CHAPTER/TOPIC: ${answers.chapter}. Taught concepts only: ${(answers.subtopics||[]).join('; ')}. Teacher lesson notes: ${answers.lessonNotes||'None'}. Difficulty: ${answers.difficulty}. Format: ${answers.format}. Existing question to replace: ${question.question}. Avoid repeating it or testing a different subject or concept. If the notes do not support a valid replacement, return {"clarificationNeeded":"..."}. Otherwise return JSON with question, options (2-4 strings), correctAnswer (exactly one option), explanation, difficulty (Easy/Medium/Difficult).`} ]});
    const data=JSON.parse(response.choices[0]?.message?.content||'{}');
    if(data.clarificationNeeded) return res.status(200).json({clarificationNeeded:data.clarificationNeeded});
    const parsed=QuizSchema.shape.questions.element.safeParse(data);
    if(!parsed.success) return res.status(502).json({error:'Replacement question failed validation.'});
    res.json({question:parsed.data});
  } catch(e:any){res.status(500).json({error:e?.message||'Could not regenerate question.'});}
});
app.post('/api/google/create-form',async(req,res)=>{
  const url=process.env.GOOGLE_APPS_SCRIPT_URL;
  const studentEmail=String(req.body.studentEmail||'').trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(studentEmail)) return res.status(400).json({error:'Enter one valid student email address.'});
  if(req.body.approved!==true) return res.status(403).json({error:'Teacher approval is required before publishing.'});
  if(!url) return res.status(503).json({error:'Google Apps Script is not configured yet. Follow google-apps-script/SETUP.md.'});
  try { const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...req.body,studentEmail,answers:{...(req.body.answers||{}),teacherEmail:DEFAULT_TEACHER_EMAIL},action:'createQuizForm',secret:process.env.GOOGLE_APPS_SCRIPT_SECRET})}); const data=await r.json(); if(!r.ok||data.error) return res.status(502).json(data); res.json(data); }
  catch(e:any){res.status(502).json({error:e.message||'Could not reach Google Apps Script.'});}
});
app.post('/api/google/report',async(req,res)=>{
  const url=process.env.GOOGLE_APPS_SCRIPT_URL;
  if(!url) return res.status(503).json({error:'Google Apps Script is not configured yet.'});
  try { const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...req.body,teacherEmail:DEFAULT_TEACHER_EMAIL,action:'sendReport',secret:process.env.GOOGLE_APPS_SCRIPT_SECRET})}); const data=await r.json(); res.status(r.ok?200:502).json(data); }
  catch(e:any){res.status(502).json({error:e.message||'Could not reach Google Apps Script.'});}
});
const __dirname=path.dirname(fileURLToPath(import.meta.url));
const publicDir=path.resolve(__dirname,'../dist/public');
app.use(express.static(publicDir));
app.get('*',(_req,res)=>res.sendFile(path.join(publicDir,'index.html')));
app.listen(port,'0.0.0.0',()=>console.log(`FocusBand Quiz Assistant server listening on http://localhost:${port}`));
