import express from 'express';
import cors from 'cors';
import multer from 'multer';
import {Queue} from 'bullmq';
import {GoogleGenerativeAIEmbeddings} from "@langchain/google-genai";
import {QdrantVectorStore} from "@langchain/qdrant";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { GoogleGenerativeAI } from '@google/generative-ai';
import IORedis from "ioredis";
import dotenv from 'dotenv';

dotenv.config();

//If used the gemini official sdk 
// const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
// const model=genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

//Else use langchain wrapper
const model=new ChatGoogleGenerativeAI({
  model:'gemini-1.5-flash',
  apiKey:process.env.GEMINI_API_KEY,
})

const connection = new IORedis(process.env.REDIS_URL);

const queue = new Queue("file-upload-queue", { connection });

//file upload setup using multer
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/')
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9)
    cb(null, `${uniqueSuffix}-${file.originalname}` );
  }
})




const upload=multer({storage:storage});

const app=express();
app.use(cors());

app.get("/",(req,res)=>{
    return res.json({status:"All Good"})
})

app.post("/upload/pdf", upload.single('pdf'), async (req,res)=>{
    await queue.add("file-ready",{
        filename:req.file.originalname,
        destination:req.file.destination,
        path:req.file.path,
    });
    return res.json({message:"Uploaded and queued for processing.."});
});

app.get("/chat",async (req,res)=>{
  try{
    const userQuery=req.query.message;

  if(!userQuery){
    return res.status(400).json({error:"Message is required"});
  }

  const embeddings = new GoogleGenerativeAIEmbeddings({
    model: "models/embedding-001",
    apiKey: process.env.GEMINI_API_KEY,
  });
  
  const vectorStore = await QdrantVectorStore.fromExistingCollection(embeddings, {
    url: process.env.QDRANT_URL,
    apiKey: process.env.QDRANT_API_KEY,
  });

  const retrieve=vectorStore.asRetriever({
    k:3,
  });

  const result=await retrieve.invoke(userQuery);
  
  const context=result.map((doc)=>doc.pageContent).join("\n\n");
  
  const SYSTEM_PROMPT=`
  You are a helpful AI assistant who answers questions based on the available context from pdf file.
  Use only the given context to answer. If the answer is not in the context, say "I don't know".
  
  Context:
  ${context}
  `;

  const chatResult=await model.invoke([
    {role:"system",content:SYSTEM_PROMPT},
    {role:"user",content:userQuery}
  ])

  return res.json({
    message:chatResult.content, 
    docs:result,
  });
  }
  catch(error){
    console.error("Error in /chat endpoint:", error);
    return res.status(500).json({ error: "Something went wrong on the server." });
  }

});

const port=process.env.PORT || 8000;
app.listen(PORT,()=> console.log(`server started on port: ${PORT}`));
