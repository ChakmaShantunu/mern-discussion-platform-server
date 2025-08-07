require('dotenv').config()
const express = require('express')
const cors = require('cors')
const cookieParser = require('cookie-parser')
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb')
const jwt = require('jsonwebtoken');
const stripe = require('stripe')(process.env.STRIPE_SK_KEY)
var admin = require("firebase-admin");


const port = process.env.PORT || 5000
const app = express()

// middleware
const corsOptions = {
    origin: ['https://react-mern-discussion-platform.web.app', 'https://react-mern-discussion-platform.firebaseapp.com'],
    credentials: true,
    optionSuccessStatus: 200,
}
app.use(cors(corsOptions))

app.use(express.json())
app.use(cookieParser())

const decodedKey = Buffer.from(process.env.FB_SERVICE_KEY, 'base64').toString('utf8')
const serviceAccount = JSON.parse(decodedKey);


admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});


const verifyToken = (req, res, next) => {
    const authHeader = req.headers?.authorization;

    if (!authHeader?.startsWith('Bearer ')) {
        return res.status(401).send({ message: 'Unauthorized: No token provided' });
    }

    const token = authHeader.split(' ')[1];

    jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, (err, decoded) => {
        if (err) {
            console.error('JWT verification error:', err.message);
            return res.status(403).send({ message: 'Forbidden: Invalid token' });
        }

        req.decoded = decoded; // attach user email/role info
        next();
    });
};

const verifyFirebaseToken = async (req, res, next) => {
    const authHeader = req.headers?.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Unauthorized: No token' });
    }

    const token = authHeader.split(' ')[1];

    try {
        const decodedToken = await admin.auth().verifyIdToken(token);
        req.decodedUser = decodedToken; // saved for next
        console.log('decoded token', decodedToken)
        next();
    } catch (error) {
        console.error('Firebase verification failed:', error);
        return res.status(401).json({ message: 'Unauthorized: Invalid token' });
    }
};

const verifyAdmin = async (req, res, next) => {
    const email = req.decoded?.email;
    console.log('Decoded from JWT:', req.decoded);


    if (!email) {
        return res.status(403).send({ message: 'Forbidden: Missing user email' });
    }

    try {
        const user = await client.db('forumDB').collection('users').findOne({ email });

        if (!user || user.role !== 'admin') {
            return res.status(403).send({ message: 'Forbidden: Admins only' });
        }

        next();
    } catch (error) {
        console.error('Admin check error:', error);
        res.status(500).send({ message: 'Internal server error' });
    }
};






const verifyTokenEmail = (req, res, next) => {
    if (req.query.email !== req.decoded.email) {
        return res.status(403).send({ message: 'forbidden access' })
    }
    next();
}

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.babyuwc.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: false,
        deprecationErrors: true,
    },
})
async function run() {

    async function findUserByEmail(email) {
        return await usersCollection.findOne({ email: email });
    }

    async function checkPassword(plainPassword, hashedPassword) {

        return plainPassword === hashedPassword;
    }




    try {

        const db = client.db('forumDB')
        const postsCollection = db.collection('posts')
        const usersCollection = db.collection('users')
        const membersCollection = db.collection('members')
        const commentsCollection = db.collection('commentDoc')
        const tagsCollection = db.collection('tags')
        const reportsCollection = db.collection('reports')
        const announcementsCollection = db.collection('announcements')


        // Generate jwt token
        app.post('/jwt', async (req, res) => {
            const userData = req.body;
            const token = jwt.sign(userData, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '1d' });

            //set the cookies

            res.cookie('token', token, {
                httpOnly: true,
                secure: process.env.NODE_ENV,
                sameSite: process.env.NODE_ENV ? 'none' : 'lax'
            })
            res.send({ success: true });
        })

        app.post('/social-login', verifyFirebaseToken, async (req, res) => {
            const email = req.decodedUser?.email;

            if (!email) {
                return res.status(401).json({ message: 'Unauthorized: Email missing' });
            }

            const token = jwt.sign({ email }, process.env.ACCESS_TOKEN_SECRET, {
                expiresIn: '1d',
            });

            res.cookie('token', token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
            });

            res.json({ token });
        });



        app.post('/login', verifyFirebaseToken, async (req, res) => {
            const { email, password } = req.body;
            const user = await usersCollection.findOne({ email });
            if (!user) return res.status(401).json({ message: 'Invalid credentials' });

            if (password !== user.password) {  // <-- changed here
                return res.status(401).json({ message: 'Invalid credentials' });
            }

            const token = jwt.sign({ email }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '1d' });

            res.cookie('token', token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
            });

            res.json({
                token, user: {
                    email: user.email,
                    name: user.name,
                    role: user.role,
                    photoURL: user.photoURL
                },
            });
        });






        // Logout
        app.get('/logout', async (req, res) => {
            try {
                res
                    .clearCookie('token', {
                        maxAge: 0,
                        secure: process.env.NODE_ENV === 'production',
                        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'strict',
                    })
                    .send({ success: true })
            } catch (err) {
                res.status(500).send(err)
            }
        })

        app.post("/create-payment-intent", async (req, res) => {
            const amountCent = req.body.amountCent;

            try {
                const paymentIntent = await stripe.paymentIntents.create({
                    amount: amountCent,
                    currency: "usd",
                    payment_method_types: ["card"]
                });

                res.send({ clientSecret: paymentIntent.client_secret });

            } catch (err) {
                console.error('Stripe create payment intent error:', err);
                res.status(500).send({ message: err.message });
            }
        });


        app.post('/members', async (req, res) => {
            try {
                const { email, name, photoURL } = req.body
                if (!email) {
                    return res.status(400).send({ message: 'Email is required' });
                }
                const memberExists = await membersCollection.findOne({ email })
                if (memberExists) {
                    return res.status(409).send({ message: 'Already a member' });
                }
                const newMember = {
                    email,
                    name,
                    photoURL,
                    joinedAt: new Date()
                };
                const result = await membersCollection.insertOne(newMember);
                res.send(result);
            } catch (error) {
                console.error('Error inserting user:', error.message);
                res.status(500).send({ message: 'Internal server error' });
            }
        })

        // ✅ GET single user by email

        app.get('/users/:email', async (req, res) => {
            const email = req.params.email;

            try {
                const user = await usersCollection.findOne({ email });

                if (!user) {
                    return res.status(404).send({ message: 'User not found' });
                }

                res.send(user);
            } catch (err) {
                res.status(500).send({ message: err.message });
            }
        });

        // GET all users

        app.get('/users', async (req, res) => {
            const search = req.query.search || '';
            const query = search
                ? { name: { $regex: search, $options: 'i' } }
                : {};

            const users = await usersCollection.find(query).toArray();
            res.send(users);
        });


        // PATCH make admin
        app.patch('/users/admin/:id', async (req, res) => {
            const id = req.params.id;
            const filter = { _id: new ObjectId(id) };
            const updateDoc = { $set: { role: 'admin' } };
            const result = await usersCollection.updateOne(filter, updateDoc);
            res.send(result);
        });





        app.patch('/users/:email', async (req, res) => {
            const email = req.params.email;
            const { role, badge } = req.body;
            const result = await usersCollection.updateOne(
                { email },
                { $set: { role, badge } }
            );
            res.send(result);
        });

        app.get('/users/:email/role', async (req, res) => {
            const email = decodeURIComponent(req.params.email);
            const user = await usersCollection.findOne({ email });
            if (!user) {
                return res.status(404).send({ message: 'User not found' });
            }
            res.send({ role: user.role || 'user' });
        });


        app.post('/users', async (req, res) => {
            try {
                const { email, name, photoURL, password } = req.body
                if (!email) {
                    return res.status(400).send({ message: 'Email is required' });
                }
                const userExists = await usersCollection.findOne({ email })
                if (userExists) {
                    await usersCollection.updateOne({ email }, {
                        $set: {
                            lastLogin: new Date()
                        }
                    })
                    return res.status(200).send({ message: 'user already exist' })
                }
                const user = {
                    email,
                    name: name || 'Anonymous',
                    password,
                    photoURL: photoURL || null,
                    badge: 'bronze',
                    role: 'user',
                    createdAt: new Date(),
                    lastLogin: new Date()
                }
                const result = await usersCollection.insertOne(user)
                res.send(result);
            } catch (error) {
                console.error('Error inserting user:', error.message);
                res.status(500).send({ message: 'Internal server error' });
            }
        });

        app.get('/posts/user/:email', async (req, res) => {
            try {
                const email = req.params.email;
                const posts = await postsCollection.find({ 'author.email': email }).toArray();
                res.send(posts);
            } catch (error) {
                res.status(500).send({ message: error.message });
            }
        });

        app.get('/posts/recent/:email', async (req, res) => {
            try {
                const email = req.params.email;
                const posts = await postsCollection.find({ 'author.email': email }).sort({ createdAt: -1 }).limit(3).toArray()
                res.send(posts)

            } catch (error) {
                console.error(error);
                res.status(500).send({ message: 'Failed to fetch recent posts' });
            }
        })

        app.delete('/posts/:id', async (req, res) => {
            try {
                const id = req.params.id;
                const result = await postsCollection.deleteOne({ _id: new ObjectId(id) });
                res.send(result); // <-- This should be an object like { deletedCount: 1 }
            } catch (error) {
                res.status(500).send({ message: error.message });
            }
        });

        //  GET /comments/:postId

        app.get('/comments/:postId', async (req, res) => {
            try {
                const { postId } = req.params;

                if (!postId) {
                    return res.status(400).send({ message: 'Post ID is required' });
                }

                const comments = await commentsCollection
                    .find({ postId })
                    .sort({ createdAt: -1 }) // Latest first
                    .toArray();

                res.send(comments);
            } catch (error) {
                console.error('Error fetching comments:', error.message);
                res.status(500).send({ message: 'Internal Server Error' });
            }
        });


        app.post('/post/:postId/comment', async (req, res) => {
            const { postId } = req.params;
            const { user, photo, text, time } = req.body;

            // Validation
            if (!postId || !user || !text) {
                return res.status(400).send({ message: 'Missing required fields' });
            }

            const commentDoc = {
                postId,
                commenterName: user,
                commenterPhoto: photo,
                commentText: text,
                createdAt: new Date(time),
                feedback: '',
                isReported: false,
            };

            try {
                const result = await commentsCollection.insertOne(commentDoc);
                res.send({ insertedId: result.insertedId });
            } catch (error) {
                res.status(500).send({ message: error.message });
            }
        });





        app.get('/posts', async (req, res) => {
            try {
                const { sort = 'newest', page = 1, limit = 5 } = req.query;
                const skip = (parseInt(page) - 1) * parseInt(limit);

                let pipeline = [];

                
                const totalCount = await postsCollection.countDocuments();

                
                if (sort === 'popularity') {
                    pipeline.push(
                        {
                            $addFields: {
                                voteDifference: { $subtract: ["$upVote", "$downVote"] }
                            }
                        },
                        {
                            $sort: { voteDifference: -1 }
                        }
                    );
                } else {
                    pipeline.push({
                        $sort: { createdAt: -1 }
                    });
                }

                
                pipeline.push(
                    { $skip: skip },
                    { $limit: parseInt(limit) }
                );

                
                pipeline.push({
                    $lookup: {
                        from: 'commentDoc', // ✅ your actual comment collection
                        localField: 'title',
                        foreignField: 'postTitle',
                        as: 'comments'
                    }
                });

                
                pipeline.push({
                    $addFields: {
                        commentCount: { $size: "$comments" }
                    }
                });

                
                pipeline.push({
                    $project: {
                        comments: 0
                    }
                });

                const posts = await postsCollection.aggregate(pipeline).toArray();

                
                res.send({ posts, totalCount });

            } catch (error) {
                console.error(error);
                res.status(500).send({ message: "Server error" });
            }
        });





        app.get('/posts/search', async (req, res) => {
            try {
                const { tag } = req.query;
                if (!tag) {
                    return res.status(400).send({ message: "Tag is required for search" });
                }

                const posts = await postsCollection
                    .find({ tags: { $regex: tag, $options: 'i' } })
                    .sort({ createdAt: -1 })
                    .toArray();

                res.send(posts);
            } catch (error) {
                console.error(error);
                res.status(500).send({ message: "Server error" });
            }
        });

        app.get('/tags', async (req, res) => {
            try {
                const tags = await postsCollection.distinct('tags');
                console.log('Tags found:', tags);
                res.send(tags);
            } catch (error) {
                console.error('Error fetching tags:', error);
                res.status(500).send({ message: 'Server Error' });
            }
        });

        app.get('/post/:id', async (req, res) => {
            const id = req.params.id
            const query = { _id: new ObjectId(id) }
            const result = await postsCollection.findOne(query)
            res.send(result);
        });

        app.get('/posts/count/:email', async (req, res) => {
            try {
                const email = req.params.email;
                if (!email) {
                    return res.status(400).send({ message: 'Email is required' });
                }

                const count = await postsCollection.countDocuments({ 'author.email': email });
                res.send({ count });
            } catch (error) {
                res.status(500).send({ message: error.message });
            }
        });

        // POST a new post
        app.post('/posts', async (req, res) => {
            try {
                const post = req.body;

                // Validation
                if (!post.title || !post.description || !post.author?.email) {
                    return res.status(400).send({ message: 'Missing required fields' });
                }

                const result = await postsCollection.insertOne(post);
                res.send({ insertedId: result.insertedId });
            } catch (error) {
                res.status(500).send({ message: error.message });
            }
        });





        app.post('/post/:id/upVote', async (req, res) => {
            const id = req.params.id
            const query = { _id: new ObjectId(id) }
            const update = { $inc: { upVote: 1 } };

            try {
                const result = await postsCollection.findOneAndUpdate(query, update, { returnDocument: 'after' });
                res.send(result)
            } catch (error) {
                res.status(500).send({ message: 'Failed to update upVote' });
            }
        })

        app.post('/post/:id/downVote', async (req, res) => {
            const id = req.params.id
            const query = { _id: new ObjectId(id) }
            const update = { $inc: { downVote: 1 } };

            try {
                const result = await postsCollection.findOneAndUpdate(query, update, { returnDocument: 'after' });
                res.send(result)
            } catch (error) {
                res.status(500).send({ message: 'Failed to update downVote' });
            }
        })

        app.post('/post/:id/comment', async (req, res) => {
            const postId = req.params.id
            const comment = req.body
            try {
                const query = { _id: new ObjectId(postId) }
                const update = {
                    $push: {
                        comments: {
                            $each: [comment],
                            $position: 0
                        }
                    }
                }
                const result = await postsCollection.updateOne(query, update);
                res.send(result);
            } catch (error) {
                console.error('Error adding comment:', error);
                res.status(500).send({ success: false, message: 'Internal Server Error' });
            }
        })

        //  Get site stats (posts, comments, users count)
        app.get('/admin/stats', verifyToken, verifyAdmin, async (req, res) => {
            try {
                const postsCount = await postsCollection.countDocuments();
                const commentsCount = await commentsCollection.countDocuments();
                const usersCount = await usersCollection.countDocuments();
                res.send({
                    posts: postsCount,
                    comments: commentsCount,
                    users: usersCount,
                });
            } catch (error) {
                res.status(500).send({ message: error.message });
            }
        });



        app.get('/tags', async (req, res) => {
            try {
                const tags = await tagsCollection.find({}).toArray();
                res.send(tags);
            } catch (error) {
                res.status(500).send({ message: 'Failed to fetch tags', error: error.message });
            }
        });

        // GET all reports with comment info
        app.get('/reports', async (req, res) => {
            try {
                const reports = await reportsCollection.find().toArray();
                res.send(reports);
            } catch (error) {
                res.status(500).send({ message: 'Failed to fetch reports' });
            }
        });

        app.get('/announcements', async (req, res) => {
            const announcements = await announcementsCollection.find().toArray();
            res.send(announcements);
        });



        app.post('/tags', async (req, res) => {
            try {
                const { tag } = req.body;

                if (!tag || typeof tag !== 'string') {
                    return res.status(400).send({ message: 'Invalid tag' });
                }

                const normalizedTag = tag.trim().toLowerCase();

                const exists = await tagsCollection.findOne({ tag: normalizedTag });
                if (exists) {
                    return res.status(409).send({ message: 'Tag already exists' });
                }

                const result = await tagsCollection.insertOne({ tag: normalizedTag });
                res.send({ insertedId: result.insertedId, message: 'Tag added' });
            } catch (err) {
                res.status(500).send({ message: 'Failed to add tag', error: err.message });
            }
        });


        app.post('/reports', verifyToken, verifyAdmin, async (req, res) => {
            try {
                const { commentId, feedback, reporterEmail } = req.body;

                if (!commentId || !feedback || !reporterEmail) {
                    return res.status(400).send({ message: 'Missing required fields' });
                }

                console.log('📦 Incoming report:', req.body);

                const reportDoc = {
                    commentId,
                    feedback,
                    reporterEmail,
                    reportedAt: new Date(),
                    resolved: false
                };

                const result = await reportsCollection.insertOne(reportDoc);
                res.send({ success: true, message: 'Report submitted', insertedId: result.insertedId });

            } catch (error) {
                console.error('❌ Report error:', error);
                res.status(500).send({ message: 'Failed to submit report', error: error.message });
            }
        });

        app.post('/announcements', verifyToken, verifyAdmin, async (req, res) => {
            const announcement = req.body;
            announcement.createdAt = new Date();
            const result = await announcementsCollection.insertOne(announcement);
            res.send(result);
        });

        // DELETE a comment
        app.delete('/comments/:id', verifyToken, verifyAdmin, async (req, res) => {
            const commentId = req.params.id;
            const result = await commentsCollection.deleteOne({ _id: new ObjectId(commentId) });
            res.send(result);
        });



        // Send a ping to confirm a successful connection
        // await client.db('admin').command({ ping: 1 })
        // console.log(
        //     'Pinged your deployment. You successfully connected to MongoDB!'
        // )
    } finally {
        // Ensures that the client will close when you finish/error
    }
}
run().catch(console.dir)

app.get('/', (req, res) => {
    res.send('Hello from mern forum Server..')
})

app.listen(port, () => {
    console.log(`mern forum plan is running on port ${port}`)
})
