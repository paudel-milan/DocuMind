import {Worker} from "bullmq";
import {GoogleGenerativeAIEmbeddings} from "@langchain/google-genai";
import {QdrantVectorStore} from "@langchain/qdrant";
import {Document} from "@langchain/core/documents";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { CharacterTextSplitter } from "@langchain/textsplitters";
import dotenv from "dotenv";

dotenv.config();

const worker=new Worker(
    'file-upload-queue',
    async (job)=>{
        try{
            console.log("📂 New job started:,${job.data.filename}");
        // const data=JSON.parse(job.data);
        const {path}=job.data;
        console.log("📄 Loading PDF...");

        const loader = new PDFLoader(path);

        const docs = await loader.load();
        console.log(`✅ PDF loaded. Extracted ${docs.length} documents.`);

        const textSplitter=new CharacterTextSplitter({
            chunkSize:1000,
            chunkOverlap:200,
        });
        const splitDocs=await textSplitter.splitDocuments(docs);

        console.log(`✅ Chunking complete. Total chunks: ${splitDocs.length}`);
 

        const embeddings = new GoogleGenerativeAIEmbeddings({
            model: "models/embedding-001",
            apiKey: process.env.GEMINI_API_KEY,
        });
        console.log("🔗 Connecting to Qdrant...");

        const vectorStore = await QdrantVectorStore.fromExistingCollection(embeddings, {
            url: 'http://localhost:6333',
            collectionName: "langchainjs-testing",
        });
        console.log("📥 Uploading chunks into vector store...");

        await vectorStore.addDocuments(docs);
        console.log("✅ All chunks stored in vector DB successfully!");
        
        console.log("🎉 Job completed for file: ${job.data.filename}");
        }
        catch (error) { 
            console.error(`❌ Job failed for file: ${job.data.filename}`, error);
            throw error;
        }

    },
    {
        concurrency:100,
        connection:{
            host:'localhost',
            port:'6379',
        }
    }    
);